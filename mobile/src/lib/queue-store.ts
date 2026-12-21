import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { migrateItem } from './queue-model';
import type { QueueItem } from './types';

const key = (userId: string): string => `orderking.queue.v1.${userId}`;

export async function loadQueue(userId: string): Promise<QueueItem[]> {
  try {
    const raw = await AsyncStorage.getItem(key(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(migrateItem).filter((i): i is QueueItem => i !== null) : [];
  } catch {
    return [];
  }
}

export async function saveQueue(userId: string, items: QueueItem[]): Promise<void> {
  await AsyncStorage.setItem(key(userId), JSON.stringify(items));
}

const photoDir = (): Directory => new Directory(Paths.document, 'queued-photos');

const PHOTO_WIDTH = 1600;
const PHOTO_QUALITY = 0.7;

/**
 * Re-encode the camera photo as a JPEG of sane size (the server accepts JPEG/PNG/WebP up to 5 MB, a raw
 * iPhone photo can be HEIC and several MB) and keep it in the documents directory: camera output lives
 * in the cache dir, which the OS may purge before we get back online.
 */
export async function persistPhoto(sourceUri: string, scanId: string): Promise<string> {
  let processed = sourceUri;
  try {
    const ctx = ImageManipulator.manipulate(sourceUri);
    ctx.resize({ width: PHOTO_WIDTH });
    const image = await ctx.renderAsync();
    processed = (await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY })).uri;
  } catch {
    processed = sourceUri; // keep the original rather than losing the proof
  }
  const dir = photoDir();
  dir.create({ idempotent: true, intermediates: true });
  const dest = new File(dir, `${scanId}.jpg`);
  if (dest.exists) dest.delete();
  new File(processed).copy(dest);
  return dest.uri;
}

export function deletePhoto(uri: string): void {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    /* already gone */
  }
}

export function photoExists(uri: string): boolean {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}
