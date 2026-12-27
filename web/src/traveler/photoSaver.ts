/**
 * Save on the traveler's page (docs/web/plan.md "Traveler flow"): the share sheet with the photos
 * as JPEG files where the browser can share files (iPhone: "Save Images" puts them in Photos),
 * else one `<a download>` per photo. `save` calls the share sheet before its first await, so it
 * must be called straight from the tap (browsers ask for a user gesture).
 */

export interface SavePhoto {
  photoId: string;
  blob: Blob;
}

/** saved: the share resolved or the downloads started; cancelled: the share sheet was closed. */
export type SaveResult = 'saved' | 'cancelled' | 'failed';

export interface ShareLike {
  canShare?(data: { files: File[] }): boolean;
  share?(data: { files: File[] }): Promise<void>;
}

export interface PhotoSaverDeps {
  navigator: ShareLike;
  document: Pick<Document, 'createElement' | 'body'>;
  createObjectUrl(blob: Blob): string;
  revokeObjectUrl(url: string): void;
  now?: () => Date;
  /** Waits before an object URL of a download is revoked (the download must have read it). */
  schedule?: (run: () => void, ms: number) => void;
}

const REVOKE_AFTER_MS = 60_000;

export class PhotoSaver {
  constructor(private readonly deps: PhotoSaverDeps) {}

  /** Whether Save opens the share sheet (the screens show the "Save Images" hint then). */
  sharesFiles(): boolean {
    return typeof this.deps.navigator.share === 'function' && this.canShare([this.probe()]);
  }

  async save(photos: readonly SavePhoto[]): Promise<SaveResult> {
    if (photos.length === 0) return 'saved';
    const files = this.files(photos);
    const nav = this.deps.navigator;
    if (typeof nav.share === 'function' && this.canShare(files)) {
      try {
        await nav.share({ files });
        return 'saved';
      } catch (error) {
        return isAbort(error) ? 'cancelled' : 'failed';
      }
    }
    return this.download(files);
  }

  private download(files: readonly File[]): SaveResult {
    const schedule = this.deps.schedule ?? ((run, ms) => void setTimeout(run, ms));
    try {
      for (const file of files) {
        const url = this.deps.createObjectUrl(file);
        const link = this.deps.document.createElement('a');
        link.href = url;
        link.download = file.name;
        link.rel = 'noopener';
        link.hidden = true;
        this.deps.document.body.append(link);
        link.click();
        link.remove();
        schedule(() => {
          this.deps.revokeObjectUrl(url);
        }, REVOKE_AFTER_MS);
      }
    } catch {
      return 'failed';
    }
    return 'saved';
  }

  private canShare(files: File[]): boolean {
    try {
      return this.deps.navigator.canShare?.({ files }) ?? false;
    } catch {
      return false;
    }
  }

  /** `PicPlease-20261226-1003-1.jpg`, numbered in grid order. */
  private files(photos: readonly SavePhoto[]): File[] {
    const stamp = fileStamp((this.deps.now ?? (() => new Date()))());
    return photos.map(
      (photo, index) =>
        new File([photo.blob], `PicPlease-${stamp}-${String(index + 1)}.jpg`, {
          type: 'image/jpeg',
        }),
    );
  }

  private probe(): File {
    return new File([], 'PicPlease.jpg', { type: 'image/jpeg' });
  }
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function fileStamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return (
    String(date.getFullYear()) +
    two(date.getMonth() + 1) +
    two(date.getDate()) +
    '-' +
    two(date.getHours()) +
    two(date.getMinutes())
  );
}
