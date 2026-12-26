/**
 * Photos not yet confirmed, kept in IndexedDB so going offline or reloading the tab loses nothing
 * (docs/web/plan.md, decision 16). A photo is deleted once confirmed, at Finish, when the session
 * ends and when this phone starts helping in another session. Storage is best effort: if IndexedDB
 * is missing or refuses, photos live in memory only.
 */

export interface StoredPhoto {
  /** Local id, not the server's photo id. */
  id: string;
  sessionId: string;
  blob: Blob;
  thumb: Blob;
  /** For the order in the grid. */
  createdAt: number;
}

export interface PhotoStore {
  put(photo: StoredPhoto): Promise<void>;
  delete(id: string): Promise<void>;
  /** This session's photos, oldest first. */
  list(sessionId: string): Promise<StoredPhoto[]>;
  /** Deletes the photos of every other session. */
  keepOnly(sessionId: string): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;
}

export class MemoryPhotoStore implements PhotoStore {
  readonly photos = new Map<string, StoredPhoto>();

  put(photo: StoredPhoto): Promise<void> {
    this.photos.set(photo.id, photo);
    return Promise.resolve();
  }

  delete(id: string): Promise<void> {
    this.photos.delete(id);
    return Promise.resolve();
  }

  list(sessionId: string): Promise<StoredPhoto[]> {
    return Promise.resolve(
      [...this.photos.values()]
        .filter((p) => p.sessionId === sessionId)
        .sort((a, b) => a.createdAt - b.createdAt),
    );
  }

  keepOnly(sessionId: string): Promise<void> {
    for (const [id, p] of this.photos) if (p.sessionId !== sessionId) this.photos.delete(id);
    return Promise.resolve();
  }

  deleteSession(sessionId: string): Promise<void> {
    for (const [id, p] of this.photos) if (p.sessionId === sessionId) this.photos.delete(id);
    return Promise.resolve();
  }
}

const DB_NAME = 'picplease-helper';
const STORE = 'photos';

/** IndexedDB store; every failure falls back to the memory copy so the flow never breaks. */
export class IndexedDbPhotoStore implements PhotoStore {
  private readonly memory = new MemoryPhotoStore();
  private db: Promise<IDBDatabase | null> | null = null;

  constructor(private readonly factory: IDBFactory | undefined = globalThis.indexedDB) {}

  async put(photo: StoredPhoto): Promise<void> {
    await this.memory.put(photo);
    await this.run('readwrite', (store) => store.put(photo));
  }

  async delete(id: string): Promise<void> {
    await this.memory.delete(id);
    await this.run('readwrite', (store) => store.delete(id));
  }

  async list(sessionId: string): Promise<StoredPhoto[]> {
    const all = await this.run('readonly', (store) => store.getAll() as IDBRequest<StoredPhoto[]>);
    if (all === null) return this.memory.list(sessionId);
    return all.filter((p) => p.sessionId === sessionId).sort((a, b) => a.createdAt - b.createdAt);
  }

  async keepOnly(sessionId: string): Promise<void> {
    await this.memory.keepOnly(sessionId);
    await this.deleteWhere((p) => p.sessionId !== sessionId);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.memory.deleteSession(sessionId);
    await this.deleteWhere((p) => p.sessionId === sessionId);
  }

  private async deleteWhere(match: (p: StoredPhoto) => boolean): Promise<void> {
    const all = await this.run('readonly', (store) => store.getAll() as IDBRequest<StoredPhoto[]>);
    for (const p of all ?? []) if (match(p)) await this.run('readwrite', (s) => s.delete(p.id));
  }

  private open(): Promise<IDBDatabase | null> {
    this.db ??= new Promise((resolve) => {
      try {
        if (!this.factory) {
          resolve(null);
          return;
        }
        const request = this.factory.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore(STORE, { keyPath: 'id' });
        };
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          resolve(null);
        };
        request.onblocked = () => {
          resolve(null);
        };
      } catch {
        resolve(null);
      }
    });
    return this.db;
  }

  private async run<T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T | null> {
    const db = await this.open();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const request = action(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          resolve(null);
        };
      } catch {
        resolve(null);
      }
    });
  }
}
