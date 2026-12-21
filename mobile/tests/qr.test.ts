import { describe, expect, it } from 'vitest';
import { parseRoomCode } from '../src/lib/qr';

const id = '3f2b8c1e-9d4a-4b7e-8a61-2c5d7e9f0a11';
const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';

describe('parseRoomCode', () => {
  it('parses a valid room code', () => {
    expect(parseRoomCode(`orderking://room/${id}/${token}`)).toEqual({ roomId: id, token });
  });
  it('rejects foreign QR codes', () => {
    for (const bad of ['https://example.com', 'orderking://room/x/y', `orderking://room/${id}/short`, '', `orderking://room/${id}/${token}/extra`, `javascript:alert(1)`]) {
      expect(parseRoomCode(bad), bad).toBeNull();
    }
  });
});
