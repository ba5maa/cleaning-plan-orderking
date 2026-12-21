/**
 * The ONE place that decides how a proof photo is sent. Kept free of React Native imports so the same
 * code runs in the app and in the Node end-to-end test (tests/upload.e2e.test.ts).
 *
 * Expo SDK 52+ ships its own `fetch`. It does NOT understand React Native's legacy multipart part
 * `{ uri, name, type }` (it throws, or sends junk), so the part must be a real Blob. In the app that
 * Blob is expo-file-system's `File` (it carries name + MIME type from the file). The multipart field
 * name is `photo`, which is what POST /scans/:id/photo expects.
 */
export interface PhotoUploadResponse {
  attached: boolean;
  already_attached?: boolean;
}

export type FormRequest = (path: string, form: FormData) => Promise<unknown>;

export function buildPhotoForm(photo: Blob): FormData {
  const form = new FormData();
  form.append('photo', photo);
  return form;
}

export async function uploadScanPhoto(scanId: string, photo: Blob, send: FormRequest): Promise<PhotoUploadResponse> {
  return (await send(`/scans/${scanId}/photo`, buildPhotoForm(photo))) as PhotoUploadResponse;
}
