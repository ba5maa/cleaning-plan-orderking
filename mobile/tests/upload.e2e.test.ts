/**
 * End-to-end check of the REAL client code path against a running backend:
 *   api() -> runSync() (scan batch, then photo) -> uploadScanPhoto() -> signed URL shows the image.
 * Skipped unless E2E_API_URL is set:   E2E_API_URL=http://localhost:3000 npm run test:e2e
 *
 * Node's File/FormData/fetch stand in for Expo's: the multipart part is a Blob with a name and MIME type,
 * which is exactly what expo-file-system's `File` is inside the app (see src/lib/photo-upload.ts).
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { api, configureApi } from '../src/lib/api';
import { uploadScanPhoto } from '../src/lib/photo-upload';
import { newQueueItem } from '../src/lib/queue-model';
import { runSync, type ItemResult } from '../src/lib/sync-engine';
import type { QueueItem } from '../src/lib/types';

const BASE = process.env.E2E_API_URL;
const PASSWORD = process.env.E2E_PASSWORD ?? 'Demo#Pass2026!';

// a minimal valid PNG (1x1) and a JPEG header - the server sniffs magic bytes
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffd9', 'hex');

async function login(email: string): Promise<string> {
  const r = await api<{ access_token: string }>('/auth/login', { method: 'POST', body: { email, password: PASSWORD }, auth: false });
  return r.access_token;
}

describe.skipIf(!BASE)('mobile client against the real backend', () => {
  let staffToken = '';
  let adminToken = '';
  let room: { id: string; qr_token: string; name: string };

  it('logs in and finds a room', async () => {
    configureApi({ baseUrl: BASE as string, get: () => staffToken || null, onUnauthorized: () => undefined });
    adminToken = await login('admin@orderking.test');
    staffToken = await login('staff@orderking.test');
    configureApi({ baseUrl: BASE as string, get: () => adminToken, onUnauthorized: () => undefined });
    const rooms = await api<{ items: { id: string; qr_token: string; name: string; is_active: boolean }[] }>('/rooms');
    room = rooms.items.find((r) => r.is_active) as typeof room;
    expect(room.qr_token.length).toBeGreaterThan(30);
  });

  function deps(files: Map<string, { bytes: Buffer; type: string }>, uploads: string[]) {
    return {
      syncBatch: async (scans: Parameters<typeof api>[1] extends never ? never : unknown[]) =>
        (await api<{ results: ItemResult[] }>('/scans/sync', { method: 'POST', body: { scans } })).results,
      uploadPhoto: async (scanId: string, uri: string) => {
        uploads.push(scanId);
        const f = files.get(uri);
        if (!f) throw new Error('no such file');
        const blob = new File([new Uint8Array(f.bytes)], `${scanId}.jpg`, { type: f.type }); // same shape as expo-file-system's File
        await uploadScanPhoto(scanId, blob as unknown as Blob, (path, form) => api(path, { method: 'POST', form }));
      },
      photoExists: (uri: string) => files.has(uri),
      deleteFile: (uri: string) => { files.delete(uri); },
    };
  }

  function queued(photoUri: string | null): QueueItem {
    return newQueueItem({ scan_id: randomUUID(), qr_token: room.qr_token, room_id: room.id, room_name: room.name, floor: 1, scanned_at: new Date().toISOString(), checklist: [{ label: 'Floor cleaned', checked: true }], photo_uri: photoUri });
  }

  async function adminScan(id: string) {
    configureApi({ baseUrl: BASE as string, get: () => adminToken, onUnauthorized: () => undefined });
    const page = await api<{ items: { id: string; has_photo: boolean; photo_url: string | null }[] }>('/scans', { query: { room_id: room.id, page_size: 50 } });
    return page.items.find((s) => s.id === id);
  }

  it('syncs a scan WITH a photo: scan created, photo attached, item leaves the queue, signed URL serves the image', async () => {
    configureApi({ baseUrl: BASE as string, get: () => staffToken, onUnauthorized: () => undefined });
    const files = new Map([['file:///a.jpg', { bytes: JPEG, type: 'image/jpeg' }]]);
    const uploads: string[] = [];
    const item = queued('file:///a.jpg');
    const out = await runSync([item], deps(files, uploads));
    expect(out.created).toBe(1);
    expect(out.photosUploaded).toBe(1);
    expect(out.items).toHaveLength(0);
    expect(files.size).toBe(0);

    const seen = await adminScan(item.scan_id);
    expect(seen?.has_photo).toBe(true);
    expect(seen?.photo_url).toMatch(/^https:\/\//);
    const img = await fetch(seen?.photo_url as string);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toMatch(/image\/jpeg/);
    expect(Buffer.from(await img.arrayBuffer()).equals(JPEG)).toBe(true); // the exact bytes arrived
  });

  it('retry safety: a lost scan response + a second sync create no second cleaning and attach one photo', async () => {
    configureApi({ baseUrl: BASE as string, get: () => staffToken, onUnauthorized: () => undefined });
    const item = queued('file:///b.png');
    const files = new Map([['file:///b.png', { bytes: PNG, type: 'image/png' }]]);
    // 1st attempt: the app never learned the scan arrived (item still pending) -> sends it again
    const first = await runSync([item], { ...deps(files, []), uploadPhoto: async () => { throw new Error('boom'); } });
    expect(first.created).toBe(1);
    const again = await runSync([item], deps(files, []));
    expect(again.duplicates).toBe(1);
    expect(again.created).toBe(0);
    expect(again.photosUploaded).toBe(1);
    const dup = await runSync([{ ...item, scan_state: 'synced', photo_state: 'pending', photo_uri: 'file:///b.png' }], deps(new Map([['file:///b.png', { bytes: PNG, type: 'image/png' }]]), []));
    expect(dup.photosUploaded).toBe(1); // server answers already_attached -> treated as done
    const seen = await adminScan(item.scan_id);
    expect(seen?.has_photo).toBe(true);
  });

  it('documents the original bug: the legacy { uri, name, type } part never produces an image upload', async () => {
    configureApi({ baseUrl: BASE as string, get: () => staffToken, onUnauthorized: () => undefined });
    const item = queued(null);
    await runSync([item], deps(new Map(), []));
    const form = new FormData();
    form.append('photo', { uri: 'file:///x.jpg', name: 'x.jpg', type: 'image/jpeg' } as unknown as Blob);
    await expect(api(`/scans/${item.scan_id}/photo`, { method: 'POST', form })).rejects.toMatchObject({ status: expect.any(Number) });
    const seen = await adminScan(item.scan_id);
    expect(seen?.has_photo).toBe(false);
  });

  it('a non-image file is refused permanently and marked failed (cleaning stays synced)', async () => {
    configureApi({ baseUrl: BASE as string, get: () => staffToken, onUnauthorized: () => undefined });
    const item = queued('file:///c.jpg');
    const files = new Map([['file:///c.jpg', { bytes: Buffer.from('not an image at all'), type: 'image/jpeg' }]]);
    const out = await runSync([item], deps(files, []));
    expect(out.items[0]).toMatchObject({ scan_state: 'synced', photo_state: 'failed' });
    expect(out.items[0]?.photo_error).toBeTruthy();
  });
});
