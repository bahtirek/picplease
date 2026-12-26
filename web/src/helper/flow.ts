/**
 * The helper flow after the claim (docs/web/flow-and-states.md): the intro's Open camera opens
 * the phone's camera app; each photo it returns is checked (taken just now, readable), encoded
 * and queued; Finish asks first while photos are not all sent; then All sent. Lifecycle and
 * realtime call sessionFinished and sessionEnded.
 */
import type { ApiClient } from '../core/api';
import { CompressError, preparePhoto, type PreparedPhoto } from './compressor';
import type { PhotoStore, StoredPhoto } from './photoStore';
import { captureTime, isFresh, type PhotoFile } from './photoTime';
import { unsent, type HelperSession, type Store } from './state';
import type { TokenStore } from './tokenStore';
import { Uploader, type UploaderDeps, type UploaderSnapshot } from './uploader';

/** The hidden file input with capture: open() must run inside the tap. */
export interface CameraInput {
  open(): void;
}

export type PickedFile = PhotoFile & Blob;

export interface FlowDeps {
  store: Store;
  api: Pick<ApiClient, 'issueUpload' | 'confirm' | 'finish'>;
  tokens: TokenStore;
  photos: PhotoStore;
  camera: CameraInput;
  prepare?: (file: Blob, maxBytes: number) => Promise<PreparedPhoto>;
  captureTime?: (file: PhotoFile) => Promise<number | null>;
  now?: () => number;
  /** Passed to the uploader (tests use fakes). */
  uploader?: Pick<UploaderDeps, 'fetch' | 'sleep' | 'newId'>;
}

export class HelperFlow {
  private uploader: Uploader | null = null;
  private wrapping = false;
  private cameraIsOpen = false;
  private readonly prepare: (file: Blob, maxBytes: number) => Promise<PreparedPhoto>;
  private readonly captureTime: (file: PhotoFile) => Promise<number | null>;
  private readonly now: () => number;

  constructor(private readonly deps: FlowDeps) {
    this.prepare = deps.prepare ?? ((file, maxBytes) => preparePhoto(file, maxBytes));
    this.captureTime = deps.captureTime ?? captureTime;
    this.now = deps.now ?? (() => Date.now());
  }

  /** True from Open camera until the camera app returns a photo or is cancelled. */
  get cameraOpen(): boolean {
    return this.cameraIsOpen;
  }

  /**
   * After the claim, or after a reload with the tab's stored token: photos not yet confirmed come
   * back from the photo store. The intro shows until the first photo.
   */
  begin(session: HelperSession, restored: readonly StoredPhoto[] = [], sentBefore = 0): void {
    const { store } = this.deps;
    store.set({ session, screen: restored.length > 0 || sentBefore > 0 ? 'shooting' : 'intro' });
    this.uploader = new Uploader({
      api: this.deps.api,
      session,
      store: this.deps.photos,
      sentBefore,
      online: store.get().online,
      ...this.deps.uploader,
      onChange: (snapshot) => {
        this.onUploads(snapshot);
      },
      onStop: (reason) => {
        if (reason === 'gone') this.sessionEnded();
        else void this.sessionFinished();
      },
    });
    this.uploader.restore(restored);
    this.onUploads(this.uploader.snapshot);
  }

  /**
   * Open camera, Take another, and the photo sheets' Open camera. Call it inside the tap: the
   * browser opens the camera app only from a user gesture. False when a photo cannot be taken now.
   */
  openCamera(): boolean {
    const { store } = this.deps;
    const state = store.get();
    if (state.screen !== 'intro' && state.screen !== 'shooting') return false;
    if (state.sheet === 'finishPending' || state.preparing) return false;
    if (!this.uploader?.canAdd) return false;
    if (state.sheet !== null) store.set({ sheet: null });
    this.cameraIsOpen = true;
    this.deps.camera.open();
    return true;
  }

  /** The camera app was closed without a photo (the input's cancel event, or lifecycle). */
  cameraClosed(): void {
    this.cameraIsOpen = false;
  }

  /** The camera app returned a photo. */
  async photoPicked(file: PickedFile): Promise<void> {
    this.cameraIsOpen = false;
    const { store } = this.deps;
    const uploader = this.uploader;
    const session = store.get().session;
    if (!uploader || !session || !this.canTakePhotos()) return;
    store.set({ preparing: true });
    try {
      const taken = await this.captureTime(file);
      if (!isFresh(taken, this.now())) {
        // A gallery pick: never uploaded, never stored.
        this.showSheet('photoRejected');
        return;
      }
      let prepared: PreparedPhoto;
      try {
        prepared = await this.prepare(file, session.limits.maxPhotoBytes);
      } catch (error) {
        if (!(error instanceof CompressError)) throw error;
        this.showSheet('photoUnreadable');
        return;
      }
      if (!this.canTakePhotos()) return;
      if (uploader.add(prepared) === 'accepted' && store.get().screen === 'intro') {
        store.set({ screen: 'shooting' });
      }
    } catch {
      this.showSheet('photoUnreadable');
    } finally {
      store.set({ preparing: false });
    }
  }

  /** Finish: straight to All sent when everything is sent, else the Photos still sending sheet. */
  async finishTapped(): Promise<void> {
    const state = this.deps.store.get();
    if (state.screen !== 'shooting' || state.sheet !== null) return;
    if (unsent(state) > 0) {
      this.deps.store.set({ sheet: 'finishPending' });
      return;
    }
    await this.finish();
  }

  /** Wait (the sheet's safe action), Esc, a tap on the backdrop; also closes the photo sheets. */
  dismissSheet(): void {
    this.deps.store.set({ sheet: null });
  }

  /** Finish anyway. */
  async finishAnyway(): Promise<void> {
    if (this.deps.store.get().sheet !== 'finishPending') return;
    this.deps.store.set({ sheet: null });
    await this.finish();
  }

  /** Retry on the failed-upload card or the Finish sheet: each failed photo gets a new URL. */
  retryFailed(): void {
    this.uploader?.retryFailed();
  }

  /**
   * Finish now (also the idle finish): photos without a URL are dropped, finish is called with no
   * grace, the photos with a URL finish while Keep this open shows, then All sent.
   */
  async finish(): Promise<void> {
    if (this.wrapping || this.isOver()) return;
    this.wrapping = true;
    this.cameraIsOpen = false;
    const { store, api } = this.deps;
    const uploader = this.uploader;
    uploader?.finish();
    if (uploader && uploader.counts.active > 0) store.set({ screen: 'wrappingUp', sheet: null });
    const session = store.get().session;
    if (session) {
      // Errors do not matter here: finished or gone means it is over anyway, and without an answer
      // the server finishes an idle session after 2 minutes.
      await api.finish(session.sessionId, session.token).catch(() => undefined);
    }
    await uploader?.whenIdle();
    if (this.isOver()) return;
    this.close('thanks');
  }

  /** The server finished the session (idle, grace, or realtime). */
  async sessionFinished(): Promise<void> {
    if (this.wrapping || this.isOver()) return;
    this.wrapping = true;
    const uploader = this.uploader;
    uploader?.finish();
    if (uploader && uploader.counts.active > 0) {
      this.deps.store.set({ screen: 'wrappingUp', sheet: null });
      await uploader.whenIdle();
    }
    if (this.isOver()) return;
    this.close('thanks');
  }

  /** The session is gone (stopped, revoked, expired, closed): stop everything. */
  sessionEnded(): void {
    if (this.deps.store.get().screen === 'ended') return;
    this.uploader?.end();
    this.close('ended');
  }

  setOnline(online: boolean): void {
    this.deps.store.set({ online });
    this.uploader?.setOnline(online);
    if (this.uploader) this.onUploads(this.uploader.snapshot);
  }

  /** The helper came back to the page: Keep this open shows while photos are not sent. */
  pageReturned(): void {
    const { sending, waiting } = this.deps.store.get().uploads;
    if (!this.isOver() && sending + waiting > 0) this.deps.store.set({ keepOpen: true });
  }

  private onUploads(snapshot: UploaderSnapshot): void {
    const { store, tokens } = this.deps;
    const state = store.get();
    const { counts } = snapshot;
    const full =
      state.online && state.session !== null && counts.active >= state.session.limits.maxInFlight;
    const keepOpen = state.keepOpen && counts.sending + counts.waiting > 0;
    store.set({ photos: snapshot.photos, uploads: counts, full, keepOpen });
    if (state.session && counts.sent !== state.uploads.sent) {
      tokens.saveSent(state.session.sessionId, counts.sent);
    }
    // The last photo sent while the Finish sheet was open: carry on to All sent.
    const next = store.get();
    if (next.sheet === 'finishPending' && unsent(next) === 0) void this.finish();
  }

  private canTakePhotos(): boolean {
    const screen = this.deps.store.get().screen;
    return screen === 'intro' || screen === 'shooting';
  }

  private showSheet(sheet: 'photoRejected' | 'photoUnreadable'): void {
    if (this.canTakePhotos()) this.deps.store.set({ sheet });
  }

  private isOver(): boolean {
    const screen = this.deps.store.get().screen;
    return screen === 'thanks' || screen === 'ended';
  }

  private close(screen: 'thanks' | 'ended'): void {
    this.cameraIsOpen = false;
    const session = this.deps.store.get().session;
    if (session) {
      this.deps.tokens.clear(session.sessionId);
      void this.deps.photos.deleteSession(session.sessionId);
    }
    this.deps.store.set({ screen, sheet: null, keepOpen: false });
  }
}
