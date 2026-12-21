export interface RoomCode {
  roomId: string;
  token: string;
}

const RE = /^orderking:\/\/room\/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\/([A-Za-z0-9_-]{16,256})$/;

/**
 * Room QR payload: orderking://room/<room_id>/<qr_token>. The room id lets the phone show the
 * room name and a "pending" badge while OFFLINE; the server only trusts the token.
 */
export function parseRoomCode(data: string): RoomCode | null {
  const m = RE.exec(data.trim());
  return m ? { roomId: m[1]!.toLowerCase(), token: m[2]! } : null;
}
