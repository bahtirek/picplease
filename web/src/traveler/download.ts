/** Photo bytes for the traveler's page: straight from the signed R2 URL, never through the API. */

const DOWNLOAD_TIMEOUT_MS = 60_000;

export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

/** The photo as a Blob (memory only). Throws on no answer or a non-2xx status. */
export async function fetchPhoto(url: string, fetchFn: FetchFn = fetch): Promise<Blob> {
  const response = await fetchFn(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Download failed (${String(response.status)})`);
  return response.blob();
}

/** The photo must decode before it is shown or saved. */
export async function decodes(blob: Blob): Promise<boolean> {
  try {
    const bitmap = await createImageBitmap(blob);
    bitmap.close();
    return true;
  } catch {
    return false;
  }
}
