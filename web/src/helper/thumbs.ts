/**
 * Object URLs for the grid thumbnails: one per photo id, revoked when the photo leaves the grid.
 * A6 adds img-src blob: to the CSP.
 */
export interface UrlApi {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
}

export class ThumbUrls {
  private readonly urls = new Map<string, string>();

  constructor(private readonly api: UrlApi = URL) {}

  /** Keeps the URLs of these photos, revokes the rest. */
  sync(photos: readonly { id: string; thumb: Blob }[]): void {
    const keep = new Set(photos.map((p) => p.id));
    for (const [id, url] of this.urls) {
      if (!keep.has(id)) {
        this.api.revokeObjectURL(url);
        this.urls.delete(id);
      }
    }
    for (const photo of photos) {
      if (!this.urls.has(photo.id)) this.urls.set(photo.id, this.api.createObjectURL(photo.thumb));
    }
  }

  get(id: string): string | undefined {
    return this.urls.get(id);
  }

  clear(): void {
    this.sync([]);
  }
}
