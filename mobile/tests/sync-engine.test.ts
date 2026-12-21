import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/errors';
import { runSync, type ItemResult, type SyncDeps, type SyncPayload } from '../src/lib/sync-engine';
import { newQueueItem } from '../src/lib/queue-model';
import type { QueueItem } from '../src/lib/types';

const item = (id: string, over: Partial<QueueItem> = {}): QueueItem => ({
  ...newQueueItem({
    scan_id: id, qr_token: 'T'.repeat(43), room_id: 'room', room_name: 'Lobby', floor: 1,
    scanned_at: '2026-03-02T07:00:00.000Z', checklist: [], photo_uri: over.photo_uri ?? null, now: new Date('2026-03-02T07:00:01.000Z'),
  }),
  ...over,
});

/** A fake server with the REAL contract: keyed by scan_id, replays return "duplicate". */
function fakeServer() {
  const stored = new Set<string>();
  const photos = new Map<string, number>();
  const calls = { batches: [] as SyncPayload[][], uploads: [] as string[] };
  const deps: SyncDeps & { failNextBatch?: Error; failPhoto?: Error; deleted: string[] } = {
    deleted: [],
    async syncBatch(batch) {
      calls.batches.push(batch);
      if (deps.failNextBatch) { const e = deps.failNextBatch; deps.failNextBatch = undefined; throw e; }
      return batch.map<ItemResult>((b) => {
        if (b.qr_token === 'BAD'.padEnd(43, 'x')) return { scan_id: b.scan_id, status: 'rejected', retryable: false, error: { statusCode: 404, error: 'Not Found', message: 'Unknown QR code' } };
        const dup = stored.has(b.scan_id);
        stored.add(b.scan_id);
        return { scan_id: b.scan_id, status: dup ? 'duplicate' : 'created', retryable: false };
      });
    },
    async uploadPhoto(id, uri) {
      calls.uploads.push(id);
      if (deps.failPhoto) throw deps.failPhoto;
      photos.set(id, (photos.get(id) ?? 0) + 1); // server ignores a second photo
      void uri;
    },
    photoExists: () => true,
    deleteFile(uri) { deps.deleted.push(uri); },
  };
  return { deps, stored, calls };
}

describe('runSync', () => {
  it('syncs everything and empties the queue', async () => {
    const { deps, stored } = fakeServer();
    const out = await runSync([item('a'), item('b')], deps);
    expect(out.created).toBe(2);
    expect(out.items).toHaveLength(0);
    expect(stored.size).toBe(2);
  });

  it('never creates a second cleaning when the same queue is synced twice (lost response / double trigger)', async () => {
    const { deps, stored } = fakeServer();
    const queue = [item('a'), item('b')];
    await runSync(queue, deps);
    const again = await runSync(queue, deps); // same items re-sent, e.g. the first response never arrived
    expect(stored.size).toBe(2);
    expect(again.created).toBe(0);
    expect(again.duplicates).toBe(2);
    expect(again.items).toHaveLength(0);
  });

  it('keeps items queued when the network drops mid-sync and succeeds on the next attempt', async () => {
    const { deps, stored } = fakeServer();
    deps.failNextBatch = new ApiError(0, 'offline', 'network');
    const first = await runSync([item('a')], deps);
    expect(first.stoppedBy).toBe('network');
    expect(first.items).toHaveLength(1);
    expect(first.items[0]?.scan_attempts).toBe(1);
    expect(first.items[0]?.scan_error).toMatch(/offline/);
    const second = await runSync(first.items, deps);
    expect(second.created).toBe(1);
    expect(second.items).toHaveLength(0);
    expect(stored.size).toBe(1);
  });

  it('marks a rejected scan as failed, keeps it for the user, and never auto-retries it', async () => {
    const { deps, calls } = fakeServer();
    const bad = item('bad', { qr_token: 'BAD'.padEnd(43, 'x') });
    const first = await runSync([bad, item('ok')], deps);
    expect(first.rejected).toBe(1);
    expect(first.items.map((i) => [i.scan_id, i.scan_state])).toEqual([['bad', 'rejected']]);
    expect(first.items[0]?.scan_error).toMatch(/Unknown QR/);
    const before = calls.batches.length;
    await runSync(first.items, deps);
    expect(calls.batches.length).toBe(before); // nothing pending -> nothing sent
  });

  it('uploads the photo after the scan, then removes the item and the local file', async () => {
    const { deps, calls } = fakeServer();
    const out = await runSync([item('a', { photo_uri: 'file:///p/a.jpg' })], deps);
    expect(calls.uploads).toEqual(['a']);
    expect(out.photosUploaded).toBe(1);
    expect(deps.deleted).toEqual(['file:///p/a.jpg']);
    expect(out.items).toHaveLength(0);
  });

  it('a failed photo upload does NOT re-send the scan on the next attempt', async () => {
    const { deps, calls, stored } = fakeServer();
    deps.failPhoto = new ApiError(0, 'offline', 'network');
    const first = await runSync([item('a', { photo_uri: 'file:///p/a.jpg' })], deps);
    expect(first.items).toHaveLength(1);
    expect(first.items[0]?.scan_state).toBe('synced');
    expect(first.items[0]?.photo_state).toBe('pending');
    expect(first.items[0]?.photo_error).toMatch(/offline/);
    expect(first.items[0]?.photo_uri).toBe('file:///p/a.jpg');
    deps.failPhoto = undefined;
    const batchesBefore = calls.batches.length;
    const second = await runSync(first.items, deps);
    expect(calls.batches.length).toBe(batchesBefore); // scan not re-sent
    expect(second.photosUploaded).toBe(1);
    expect(second.items).toHaveLength(0);
    expect(stored.size).toBe(1);
  });

  it('a permanently refused photo stays as "failed" (cleaning safe), keeps the file, and can be retried', async () => {
    const { deps, calls, stored } = fakeServer();
    deps.failPhoto = new ApiError(413, 'Photo is larger than 5 MB', 'photo_too_large');
    const out = await runSync([item('a', { photo_uri: 'file:///p/a.jpg' })], deps);
    expect(out.photosFailed).toBe(1);
    expect(out.items).toHaveLength(1);
    expect(out.items[0]).toMatchObject({ scan_state: 'synced', photo_state: 'failed', photo_error: 'Photo is larger than 5 MB', photo_uri: 'file:///p/a.jpg' });
    expect(deps.deleted).toEqual([]);
    const before = calls.uploads.length;
    await runSync(out.items, deps); // failed photos are not retried automatically
    expect(calls.uploads.length).toBe(before);
    expect(stored.size).toBe(1);
  });

  it('a request that cannot even be built (client error) is a failed photo, never an endless "offline" retry', async () => {
    const { deps } = fakeServer();
    deps.failPhoto = new ApiError(0, 'The request could not be sent: unsupported form part', 'client');
    const out = await runSync([item('a', { photo_uri: 'file:///p/a.jpg' })], deps);
    expect(out.stoppedBy).toBeNull();
    expect(out.items[0]?.photo_state).toBe('failed');
    expect(out.items[0]?.photo_error).toMatch(/could not be sent/);
  });

  it('a missing local photo file fails that photo without blocking the scan', async () => {
    const { deps, stored } = fakeServer();
    deps.photoExists = () => false;
    const out = await runSync([item('a', { photo_uri: 'file:///gone.jpg' })], deps);
    expect(stored.size).toBe(1);
    expect(out.items[0]).toMatchObject({ scan_state: 'synced', photo_state: 'failed' });
  });

  it('a server error on one photo is recorded and retried later; the scan stays synced', async () => {
    const { deps } = fakeServer();
    deps.failPhoto = new ApiError(502, 'Could not store the photo', 'storage_error');
    const out = await runSync([item('a', { photo_uri: 'file:///p/a.jpg' })], deps);
    expect(out.stoppedBy).toBe('server');
    expect(out.items[0]).toMatchObject({ scan_state: 'synced', photo_state: 'pending', photo_attempts: 1, photo_error: 'Could not store the photo' });
  });

  it('photos of already-synced items are uploaded even when a later scan batch failed', async () => {
    const { deps, calls } = fakeServer();
    deps.failNextBatch = new ApiError(500, 'boom');
    const synced = item('done', { scan_state: 'synced', photo_uri: 'file:///p/d.jpg', photo_state: 'pending' });
    const out = await runSync([synced, item('new')], deps);
    expect(calls.uploads).toEqual(['done']);
    expect(out.items.map((i) => i.scan_id)).toEqual(['new']);
  });

  it('stops on 401 without burning the rest of the queue', async () => {
    const { deps } = fakeServer();
    deps.failNextBatch = new ApiError(401, 'expired');
    const out = await runSync([item('a'), item('b')], deps);
    expect(out.stoppedBy).toBe('unauthorized');
    expect(out.items).toHaveLength(2);
  });

  it('sends large queues in batches of 50', async () => {
    const { deps, calls } = fakeServer();
    const many = Array.from({ length: 120 }, (_, i) => item(`id-${i}`));
    const out = await runSync(many, deps);
    expect(calls.batches.map((b) => b.length)).toEqual([50, 50, 20]);
    expect(out.created).toBe(120);
  });
});
