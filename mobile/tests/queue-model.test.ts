import { describe, expect, it } from 'vitest';
import { isComplete, isWaiting, migrateItem, needsAttention, newQueueItem, phaseOf, retried, summarize } from '../src/lib/queue-model';
import type { QueueItem } from '../src/lib/types';

const base = (over: Partial<QueueItem> = {}): QueueItem => ({
  ...newQueueItem({ scan_id: 'a', qr_token: 't', room_id: 'r', room_name: 'Lobby', floor: 1, scanned_at: '2026-01-01T00:00:00Z', checklist: [], photo_uri: 'file:///a.jpg' }),
  ...over,
});

describe('queue state machine', () => {
  it('a new item with a photo starts with both steps pending; without a photo the photo step is "none"', () => {
    expect(base()).toMatchObject({ scan_state: 'pending', photo_state: 'pending' });
    expect(base({ photo_uri: null, photo_state: 'none' }).photo_state).toBe('none');
  });

  it('is complete only when the scan is synced AND the photo is uploaded or absent', () => {
    expect(isComplete(base())).toBe(false);
    expect(isComplete(base({ scan_state: 'synced' }))).toBe(false); // photo still pending
    expect(isComplete(base({ scan_state: 'synced', photo_state: 'uploaded' }))).toBe(true);
    expect(isComplete(base({ scan_state: 'synced', photo_state: 'none' }))).toBe(true);
    expect(isComplete(base({ scan_state: 'synced', photo_state: 'failed' }))).toBe(false);
    expect(isComplete(base({ scan_state: 'rejected', photo_state: 'none' }))).toBe(false);
  });

  it('waiting vs needs-attention are separate and exclusive for the blocked states', () => {
    expect(isWaiting(base())).toBe(true);
    expect(isWaiting(base({ scan_state: 'synced' }))).toBe(true);
    expect(isWaiting(base({ scan_state: 'synced', photo_state: 'failed' }))).toBe(false);
    expect(needsAttention(base({ scan_state: 'synced', photo_state: 'failed' }))).toBe(true);
    expect(isWaiting(base({ scan_state: 'rejected' }))).toBe(false);
    expect(needsAttention(base({ scan_state: 'rejected' }))).toBe(true);
  });

  it('reports the phase of each item for the UI', () => {
    expect(phaseOf(base())).toBe('waiting-scan');
    expect(phaseOf(base({ scan_state: 'synced' }))).toBe('waiting-photo');
    expect(phaseOf(base({ scan_state: 'synced', photo_state: 'failed' }))).toBe('photo-failed');
    expect(phaseOf(base({ scan_state: 'rejected' }))).toBe('rejected');
    expect(phaseOf(base({ scan_state: 'synced', photo_state: 'uploaded' }))).toBe('complete');
  });

  it('summarises counts and the most recent reason something is still waiting', () => {
    const items = [
      base({ scan_id: '1', scan_error: 'older', last_attempt_at: '2026-01-01T10:00:00Z' }),
      base({ scan_id: '2', scan_state: 'synced', photo_error: 'Cannot reach the server.', last_attempt_at: '2026-01-01T11:00:00Z' }),
      base({ scan_id: '3', scan_state: 'rejected', scan_error: 'Unknown QR' }),
      base({ scan_id: '4', scan_state: 'synced', photo_state: 'failed', photo_error: 'too big' }),
    ];
    expect(summarize(items)).toEqual({ waiting: 2, scansWaiting: 1, photosWaiting: 1, attention: 2, lastError: 'Cannot reach the server.' });
    expect(summarize([])).toEqual({ waiting: 0, scansWaiting: 0, photosWaiting: 0, attention: 0, lastError: null });
  });

  it('retry puts only the blocked step back to pending and clears its error', () => {
    const rejected = retried(base({ scan_state: 'rejected', scan_error: 'x', scan_attempts: 3 }));
    expect(rejected).toMatchObject({ scan_state: 'pending', scan_error: null, scan_attempts: 0 });
    const photo = retried(base({ scan_state: 'synced', photo_state: 'failed', photo_error: 'x', photo_attempts: 2 }));
    expect(photo).toMatchObject({ scan_state: 'synced', photo_state: 'pending', photo_error: null, photo_attempts: 0 });
    const ok = base({ scan_state: 'synced', photo_state: 'pending', photo_error: 'net' });
    expect(retried(ok)).toEqual(ok); // nothing blocked, nothing changes
  });

  describe('migrating a queue written by the first release', () => {
    const old = { scan_id: 'o', qr_token: 't', room_id: 'r', room_name: 'Lobby', floor: 1, scanned_at: '2026-01-01T00:00:00Z', checklist: [], created_at: '2026-01-01T00:00:01Z' };
    it('scan synced + photo waiting (the stuck "waiting to sync" case) becomes waiting-photo', () => {
      expect(migrateItem({ ...old, photo_uri: 'file:///p.jpg', scan_synced: true, state: 'pending', error: null, attempts: 4 })).toMatchObject({ scan_state: 'synced', photo_state: 'pending', photo_uri: 'file:///p.jpg' });
    });
    it('unsynced stays pending, failed becomes rejected, no photo becomes none', () => {
      expect(migrateItem({ ...old, photo_uri: null, scan_synced: false, state: 'pending' })).toMatchObject({ scan_state: 'pending', photo_state: 'none' });
      expect(migrateItem({ ...old, photo_uri: null, scan_synced: false, state: 'failed', error: 'Unknown QR' })).toMatchObject({ scan_state: 'rejected', scan_error: 'Unknown QR' });
    });
    it('keeps new-format items and drops garbage', () => {
      const n = base();
      expect(migrateItem(n)).toBe(n);
      expect(migrateItem(null)).toBeNull();
      expect(migrateItem({ foo: 1 })).toBeNull();
    });
  });
});
