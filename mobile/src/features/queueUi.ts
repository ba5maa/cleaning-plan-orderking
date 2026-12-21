import { Alert } from 'react-native';
import type { QueueItem } from '../lib/types';

/** The error that explains why an item is still not synced (cleaning step first, then the photo step). */
export function lastError(i: QueueItem): string | null {
  return i.scan_state === 'rejected' || i.scan_state === 'pending' ? i.scan_error : i.photo_error;
}

export function confirmDiscard(run: () => void): void {
  Alert.alert('Discard this scan?', 'It was never recorded on the server and will be removed from this phone.', [{ text: 'Keep', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: run }]);
}
