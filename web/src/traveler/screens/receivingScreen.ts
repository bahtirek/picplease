/**
 * After the claim, one layout (traveler-state-connected, traveler-03-photos-received,
 * traveler-state-save-incomplete, traveler-state-photos-reconnecting, traveler-state-summary):
 * Connected until the first photo shows, then the grid with Arriving, not saved and saved tiles,
 * Save all, the Not saved yet and Reconnecting chips. A tap on a photo opens it big (the viewer:
 * swipe or arrow keys to the next one, Save photo while it is not saved; owner 2026-12-29), and
 * Delete there instead of Save, after "Delete this photo?" (owner 2026-12-30).
 * Done opens the Stop sheet (decision 23) and is hidden once the session ends (Stop or the helper's
 * Finish; no ✕, owner 2026-12-28); the summary has Done and Ask for more.
 */
import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { travelerText } from '../../text';
import { Icon } from '../../ui/icon';
import type { StopCheck } from '../receiver';
import { TRAVELER } from './context';
import { NightScene } from './scenes';

/** While "Photos are still arriving" is open, ask again this often (proposed). */
export const STOP_SHEET_REFRESH_MS = 3000;

type Chip = 'taking' | 'helperDone' | 'reconnecting' | 'notSaved' | 'stopped' | 'allSaved' | null;

interface TileView {
  photoId: string;
  status: 'arriving' | 'ready' | 'saved';
  url: string | null;
  /** 1-based among the shown photos; 0 for Arriving. */
  n: number;
}

@Component({
  selector: 'pic-receiving-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, NightScene],
  host: { class: 'pp-screen' },
  template: `
    <div class="pp-scene pp-scene--night"><pic-night-scene /></div>
    @if (showDone()) {
      <div class="pp-receive-bar">
        <button type="button" class="pp-pill-btn" [disabled]="checking()" (click)="openStop()">
          {{ text.receiving.done }}
        </button>
      </div>
    }

    <section class="pp-sheet pp-sheet--receive">
      <h1 class="pp-title" aria-live="polite">{{ title() }}</h1>
      @switch (chip()) {
        @case ('taking') {
          <p class="pp-chip pp-chip--pending pp-chip--lead">
            <span class="pp-chip__dot" aria-hidden="true"></span>
            {{ text.receiving.taking }}
          </p>
        }
        @case ('helperDone') {
          <p class="pp-chip pp-chip--sending pp-chip--lead" role="status" aria-live="polite">
            {{ text.receiving.helperDone }}
          </p>
        }
        @case ('reconnecting') {
          <p class="pp-chip pp-chip--waiting pp-chip--lead" role="status" aria-live="polite">
            <pic-icon name="spinner" [size]="14" />
            {{ text.receiving.reconnecting }}
          </p>
        }
        @case ('notSaved') {
          <p class="pp-chip pp-chip--waiting pp-chip--lead" role="status" aria-live="polite">
            <pic-icon name="download" [size]="14" />
            {{ text.receiving.notSavedChip(savedCount(), unsaved().length) }}
          </p>
        }
        @case ('stopped') {
          <p class="pp-chip pp-chip--sending pp-chip--lead" role="status" aria-live="polite">
            {{ text.receiving.stopped }}
          </p>
        }
        @case ('allSaved') {
          <p class="pp-chip pp-chip--sent pp-chip--lead" role="status" aria-live="polite">
            <pic-icon name="check" [size]="14" />
            {{ text.summary.allSaved }}
          </p>
        }
      }

      @if (tiles().length === 0 && !summary()) {
        <div class="pp-grid" aria-hidden="true">
          <div class="pp-tile-waiting pp-shimmer"></div>
          <div class="pp-tile-waiting pp-shimmer pp-delay-1"></div>
          <div class="pp-tile-waiting pp-shimmer pp-delay-2"></div>
        </div>
      } @else if (tiles().length > 0) {
        <div class="pp-grid">
          @for (tile of tiles(); track tile.photoId) {
            @switch (tile.status) {
              @case ('arriving') {
                <div
                  class="pp-tile-arriving"
                  role="img"
                  [attr.aria-label]="text.receiving.tile.arriving"
                >
                  <pic-icon name="spinner" [size]="26" [stroke]="2.4" />
                  {{ text.receiving.arriving }}
                </div>
              }
              @default {
                <button
                  type="button"
                  class="pp-tile pp-tile--button"
                  [attr.aria-label]="text.receiving.tile.open(tile.n)"
                  (click)="view(tile.photoId)"
                >
                  <img class="pp-tile__img" [src]="tile.url" [alt]="alt(tile)" />
                  @if (tile.status === 'saved') {
                    <span class="pp-tile__badge pp-tile__badge--saved" aria-hidden="true">
                      <pic-icon name="check" [size]="14" />
                    </span>
                  } @else if (notSaved()) {
                    <span class="pp-tile__badge pp-tile__badge--unsaved" aria-hidden="true">
                      <pic-icon name="download" [size]="14" />
                    </span>
                  }
                </button>
              }
            }
          }
        </div>
      }

      <div class="pp-grow"></div>
      @switch (hint()) {
        @case ('connected') {
          <p class="pp-hint">{{ text.connected.hint }}</p>
        }
        @case ('notSaved') {
          <p class="pp-hint pp-hint--full" role="status">
            <strong>{{ text.receiving.notSavedStrong }}</strong>{{ text.receiving.notSavedBody }}
          </p>
        }
        @case ('saveImages') {
          <p class="pp-hint">
            {{ text.receiving.hintSaveImagesBefore
            }}<strong>{{ text.receiving.hintSaveImages }}</strong>
          </p>
        }
        @case ('share') {
          <p class="pp-hint">{{ text.receiving.hintShare }}</p>
        }
        @case ('download') {
          <p class="pp-hint">{{ text.receiving.hintDownload }}</p>
        }
        @case ('closed') {
          <p class="pp-hint">{{ text.summary.closed }}</p>
        }
        @case ('saveToFinish') {
          <p class="pp-hint">{{ text.receiving.hintSaveToFinish }}</p>
        }
      }
      @if (showSave()) {
        <button
          type="button"
          class="pp-btn pp-btn--accent"
          [disabled]="unsaved().length === 0 || saving()"
          (click)="save()"
        >
          <pic-icon name="download" [size]="22" [stroke]="2.4" />
          {{ saveLabel() }}
        </button>
      }
      @if (summary()) {
        <button
          type="button"
          class="pp-btn"
          [class.pp-btn--after]="showSave()"
          (click)="ctx.actions.done()"
        >
          {{ text.summary.done }}
        </button>
        <button type="button" class="pp-btn-text" (click)="ctx.actions.askForMore()">
          {{ text.summary.askForMore }}
        </button>
      }
    </section>

    <dialog
      #sheet
      class="pp-dialog"
      aria-labelledby="pp-stop-title"
      aria-describedby="pp-stop-body"
      (cancel)="onEsc($event)"
    >
      <div class="pp-dialog__panel">
        <div class="pp-dialog__handle" aria-hidden="true"></div>
        @if (stopSheet(); as check) {
          @if (check.kind === 'arriving') {
            <div class="pp-dialog__icon pp-tone-accent" aria-hidden="true">
              <pic-icon name="image" [size]="30" />
            </div>
            <h2 id="pp-stop-title" class="pp-dialog__title">{{ text.stopSheet.arrivingTitle }}</h2>
            <p id="pp-stop-body" class="pp-dialog__body">
              {{ text.stopSheet.arrivingBody(check.uploading) }}
            </p>
            @if (check.uploading !== null) {
              <div class="pp-progress">
                <div class="pp-progress__row">
                  <pic-icon name="spinner" [size]="18" [stroke]="3" />
                  <span class="pp-progress__left">{{
                    text.stopSheet.arrivingLeft(check.uploading)
                  }}</span>
                  <span class="pp-progress__count">{{
                    text.stopSheet.arrivingCount(received(), received() + check.uploading)
                  }}</span>
                </div>
                <progress
                  class="pp-progress__bar"
                  [value]="received()"
                  [max]="received() + check.uploading"
                  [attr.aria-label]="text.stopSheet.progressLabel"
                ></progress>
              </div>
            }
          } @else {
            <div class="pp-dialog__icon pp-tone-accent" aria-hidden="true">
              <pic-icon name="pause" [size]="30" />
            </div>
            <h2 id="pp-stop-title" class="pp-dialog__title">{{ text.stopSheet.takingTitle }}</h2>
            <p id="pp-stop-body" class="pp-dialog__body">
              {{ text.stopSheet.takingBody(received()) }}
            </p>
          }
          <div class="pp-dialog__actions">
            <button type="button" class="pp-dialog__primary" autofocus (click)="keep()">
              {{ text.stopSheet.keep }}
            </button>
            <button
              type="button"
              class="pp-dialog__secondary pp-dialog__secondary--danger"
              (click)="confirmStop()"
            >
              {{ text.stopSheet.stop }}
            </button>
          </div>
        }
      </div>
    </dialog>

    <dialog
      #viewer
      class="pp-viewer"
      [attr.aria-label]="viewerLabel()"
      (cancel)="onViewerEsc($event)"
    >
      @if (viewed(); as photo) {
        <div class="pp-viewer__bar">
          <button
            type="button"
            class="pp-icon-btn pp-icon-btn--glass"
            [attr.aria-label]="text.receiving.viewer.close"
            (click)="closeViewer()"
          >
            <pic-icon name="close" [size]="22" />
          </button>
        </div>
        <div class="pp-viewer__stage">
          <img class="pp-viewer__img" [src]="photo.url" [alt]="alt(photo)" />
        </div>
        <div class="pp-viewer__actions">
          @if (photo.status === 'ready') {
            <button
              type="button"
              class="pp-btn pp-btn--accent"
              [disabled]="saving()"
              (click)="saveViewed(photo.photoId)"
            >
              <pic-icon name="download" [size]="22" [stroke]="2.4" />
              {{ text.receiving.viewer.save }}
            </button>
            <button
              type="button"
              class="pp-btn-text pp-viewer__delete"
              [disabled]="saving()"
              (click)="askDelete()"
            >
              {{ text.receiving.viewer.delete }}
            </button>
          } @else {
            <span class="pp-viewer__saved" aria-hidden="true">
              <pic-icon name="check" [size]="20" />
            </span>
          }
        </div>
      }
    </dialog>

    <dialog
      #deleteSheet
      class="pp-dialog"
      aria-labelledby="pp-delete-title"
      aria-describedby="pp-delete-body"
      (cancel)="onDeleteEsc($event)"
    >
      <div class="pp-dialog__panel">
        <div class="pp-dialog__handle" aria-hidden="true"></div>
        @if (deleting()) {
          <div class="pp-dialog__icon pp-tone-danger" aria-hidden="true">
            <pic-icon name="image" [size]="30" />
          </div>
          <h2 id="pp-delete-title" class="pp-dialog__title">
            {{ text.receiving.viewer.deleteTitle }}
          </h2>
          <p id="pp-delete-body" class="pp-dialog__body">{{ text.receiving.viewer.deleteBody }}</p>
          <div class="pp-dialog__actions">
            <button type="button" class="pp-dialog__primary" autofocus (click)="cancelDelete()">
              {{ text.receiving.viewer.deleteCancel }}
            </button>
            <button
              type="button"
              class="pp-dialog__secondary pp-dialog__secondary--danger"
              (click)="confirmDelete()"
            >
              {{ text.receiving.viewer.delete }}
            </button>
          </div>
        }
      </div>
    </dialog>
  `,
})
export class ReceivingScreen {
  protected readonly ctx = inject(TRAVELER);
  protected readonly text = travelerText;

  private readonly screen = computed(() => this.ctx.state().screen);
  /** Before Stop and before the window closes. */
  protected readonly live = computed(() => {
    const screen = this.screen();
    return screen === 'claimed' || screen === 'receiving';
  });
  /** Done shows until the session ends: the traveler's Stop or the helper's Finish (owner 2026-12-28). */
  protected readonly showDone = computed(() => this.live() && !this.ctx.state().helperFinished);
  protected readonly summary = computed(() => this.screen() === 'summary');
  private readonly stopped = computed(() => {
    const screen = this.screen();
    return screen === 'stopping' || screen === 'stopped';
  });

  private readonly photos = computed(() => this.ctx.photos()?.photos ?? []);
  protected readonly savedCount = computed(() => this.ctx.photos()?.savedCount ?? 0);
  protected readonly saving = computed(() => this.ctx.photos()?.saving ?? false);
  protected readonly unsaved = computed(() => this.photos().filter((p) => p.status === 'ready'));
  /** Saved (also before a reload) plus shown and not saved yet. */
  protected readonly received = computed(() => this.savedCount() + this.unsaved().length);
  protected readonly tiles = computed<TileView[]>(() => {
    let n = 0;
    return this.photos().map((p) => ({ ...p, n: p.status === 'arriving' ? 0 : ++n }));
  });
  /** The last Save was cancelled or failed and photos are still not saved. */
  protected readonly notSaved = computed(() => {
    const last = this.ctx.photos()?.lastSave;
    return (last === 'cancelled' || last === 'failed') && this.unsaved().length > 0;
  });

  protected readonly title = computed(() => {
    if (this.summary()) return travelerText.summary.title(this.savedCount());
    if (this.received() === 0) return travelerText.connected.title;
    return travelerText.receiving.title(this.received());
  });

  protected readonly chip = computed<Chip>(() => {
    if (this.summary()) {
      if (this.unsaved().length > 0) return 'notSaved';
      return this.savedCount() > 0 ? 'allSaved' : null;
    }
    if (this.ctx.state().reconnecting) return 'reconnecting';
    if (this.notSaved()) return 'notSaved';
    if (this.stopped()) return 'stopped';
    return this.ctx.state().helperFinished ? 'helperDone' : 'taking';
  });

  protected readonly hint = computed(() => {
    if (this.summary() && this.unsaved().length === 0) return 'closed';
    if (this.received() === 0) return 'connected';
    if (this.notSaved()) return 'notSaved';
    if (this.unsaved().length === 0 && !this.summary()) return this.stopped() ? null : 'connected';
    if (!this.summary() && this.ctx.state().helperFinished) return 'saveToFinish';
    return this.ctx.saveMode;
  });

  /** On the summary only while photos are still not saved (the bytes are still here). */
  protected readonly showSave = computed(() => !this.summary() || this.unsaved().length > 0);
  protected readonly saveLabel = computed(() =>
    this.notSaved() || this.summary()
      ? travelerText.receiving.saveCount(this.unsaved().length)
      : travelerText.receiving.saveAll,
  );

  /** The Stop check is running: Done waits for it. */
  protected readonly checking = signal(false);
  protected readonly stopSheet = signal<StopCheck | null>(null);
  private readonly sheet = viewChild.required<ElementRef<HTMLDialogElement>>('sheet');
  private refresh: ReturnType<typeof setTimeout> | null = null;

  /** The photo open big, by id so it stays open as the grid changes. */
  protected readonly viewing = signal<string | null>(null);
  /** Photos that can open: shown, with their bytes (not Arriving). */
  private readonly viewable = computed(() =>
    this.tiles().filter((t) => t.status !== 'arriving' && t.url !== null),
  );
  private readonly viewedIndex = computed(() =>
    this.viewable().findIndex((t) => t.photoId === this.viewing()),
  );
  protected readonly viewed = computed(() => this.viewable()[this.viewedIndex()] ?? null);
  protected readonly viewerLabel = computed(() =>
    this.viewed()
      ? travelerText.receiving.viewer.label(this.viewedIndex() + 1, this.viewable().length)
      : null,
  );
  private readonly viewer = viewChild.required<ElementRef<HTMLDialogElement>>('viewer');
  /** The photo "Delete this photo?" asks about. */
  protected readonly deleting = signal<string | null>(null);
  private readonly deleteSheet = viewChild.required<ElementRef<HTMLDialogElement>>('deleteSheet');
  private swipeStart: { x: number; y: number } | null = null;
  private swiped = false;

  constructor() {
    afterRenderEffect(() => {
      const open = this.stopSheet() !== null;
      const dialog = this.sheet().nativeElement;
      if (open && !dialog.open) dialog.showModal();
      else if (!open && dialog.open) dialog.close();
    });
    afterRenderEffect(() => {
      const open = this.viewed() !== null;
      const dialog = this.viewer().nativeElement;
      if (open && !dialog.open) dialog.showModal();
      else if (!open && dialog.open) dialog.close();
    });
    afterRenderEffect(() => {
      const open = this.deleting() !== null;
      const dialog = this.deleteSheet().nativeElement;
      if (open && !dialog.open) dialog.showModal();
      else if (!open && dialog.open) dialog.close();
    });
    // The photo left the grid (its bytes were freed): the viewer closes.
    effect(() => {
      if (this.viewing() !== null && this.viewed() === null) this.viewing.set(null);
    });
    // The viewer closed or the photo was saved meanwhile: no question left to ask.
    effect(() => {
      const id = this.deleting();
      if (id !== null && (this.viewed()?.photoId !== id || this.viewed()?.status !== 'ready')) {
        this.deleting.set(null);
      }
    });
    afterNextRender(() => {
      // Swipes and taps beside the photo, on the dialog so the stage needs no handlers of its own.
      const viewer = this.viewer().nativeElement;
      const deleteSheet = this.deleteSheet().nativeElement;
      deleteSheet.addEventListener('click', (event) => {
        if (event.target === deleteSheet) this.cancelDelete();
      });
      viewer.addEventListener('pointerdown', (event) => {
        this.onPointerDown(event);
      });
      viewer.addEventListener('pointerup', (event) => {
        this.onPointerUp(event);
      });
      viewer.addEventListener('keydown', (event) => {
        this.onViewerKey(event);
      });
      viewer.addEventListener('click', (event) => {
        this.onStageClick(event);
      });
      // The panel fills the dialog, so only a tap on the backdrop lands on the dialog itself.
      const dialog = this.sheet().nativeElement;
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) this.keep();
      });
    });
    // Stopped, finished by the helper, or the window closed, while the sheet is open: Done is gone.
    effect(() => {
      if (!this.showDone()) this.keep();
    });
    inject(DestroyRef).onDestroy(() => {
      this.cancelRefresh();
    });
  }

  protected alt(tile: TileView): string {
    if (tile.status === 'saved') return travelerText.receiving.tile.saved(tile.n);
    return this.notSaved()
      ? travelerText.receiving.tile.notSaved(tile.n)
      : travelerText.receiving.tile.ready(tile.n);
  }

  protected view(photoId: string): void {
    this.viewing.set(photoId);
  }

  protected closeViewer(): void {
    this.viewing.set(null);
  }

  /** The next (1) or previous (-1) photo; stays at the ends. */
  protected step(by: 1 | -1): void {
    const next = this.viewable()[this.viewedIndex() + by];
    if (next) this.viewing.set(next.photoId);
  }

  protected askDelete(): void {
    this.deleting.set(this.viewed()?.photoId ?? null);
  }

  protected cancelDelete(): void {
    this.deleting.set(null);
  }

  protected onDeleteEsc(event: Event): void {
    event.preventDefault();
    this.cancelDelete();
  }

  /** Delete, then the next photo (or the one before it); the viewer closes after the last one. */
  protected confirmDelete(): void {
    const photoId = this.deleting();
    this.deleting.set(null);
    if (photoId === null) return;
    const list = this.viewable();
    const at = list.findIndex((t) => t.photoId === photoId);
    const next = list[at + 1] ?? list[at - 1];
    this.viewing.set(next ? next.photoId : null);
    this.ctx.actions.deletePhoto(photoId);
  }

  protected onViewerEsc(event: Event): void {
    event.preventDefault();
    this.closeViewer();
  }

  private onViewerKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowRight') this.step(1);
    else if (event.key === 'ArrowLeft') this.step(-1);
  }

  private onPointerDown(event: PointerEvent): void {
    this.swipeStart = { x: event.clientX, y: event.clientY };
    this.swiped = false;
  }

  /** A sideways swipe of 50 px or more: left for the next photo, right for the previous one. */
  private onPointerUp(event: PointerEvent): void {
    const start = this.swipeStart;
    this.swipeStart = null;
    if (!start || (event.target as Element).closest('button')) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
    this.swiped = true;
    this.step(dx < 0 ? 1 : -1);
  }

  /** A tap beside the photo closes the viewer; the click that ends a swipe does not. */
  private onStageClick(event: MouseEvent): void {
    if (this.swiped) {
      this.swiped = false;
      return;
    }
    const target = event.target as Element;
    if (target.classList.contains('pp-viewer__stage') || target === this.viewer().nativeElement) {
      this.closeViewer();
    }
  }

  protected save(): void {
    void this.ctx.actions.save();
  }

  /** Save photo in the viewer: once saved, back to the grid (unless another photo is shown by then). */
  protected async saveViewed(photoId: string): Promise<void> {
    const result = await this.ctx.actions.save([photoId]);
    if (result === 'saved' && this.viewing() === photoId) this.closeViewer();
  }

  /** Done: no sheet once the helper finished and nothing uploads (Done stops at once). */
  protected async openStop(): Promise<void> {
    if (this.checking() || !this.showDone()) return;
    this.checking.set(true);
    let check: StopCheck;
    try {
      check = await this.ctx.actions.checkStop();
    } finally {
      this.checking.set(false);
    }
    if (!this.showDone()) return;
    if (check.kind === 'none') {
      this.ctx.actions.stop();
      return;
    }
    this.stopSheet.set(check);
    this.scheduleRefresh();
  }

  /** Keep waiting, Esc, a tap on the backdrop. */
  protected keep(): void {
    this.cancelRefresh();
    this.stopSheet.set(null);
  }

  protected confirmStop(): void {
    this.keep();
    this.ctx.actions.stop();
  }

  protected onEsc(event: Event): void {
    event.preventDefault();
    this.keep();
  }

  /**
   * "Photos are still arriving" follows the uploads; when the last one is in, the sheet closes as
   * if Keep waiting was chosen (designs/README.md "Live content").
   */
  private scheduleRefresh(): void {
    this.cancelRefresh();
    if (this.stopSheet()?.kind !== 'arriving') return;
    this.refresh = setTimeout(() => {
      this.refresh = null;
      void this.ctx.actions.checkStop().then((check) => {
        if (this.stopSheet()?.kind !== 'arriving') return;
        if (check.kind !== 'arriving') {
          this.keep();
          return;
        }
        // No answer this time: keep the last count.
        if (check.uploading !== null) this.stopSheet.set(check);
        this.scheduleRefresh();
      });
    }, STOP_SHEET_REFRESH_MS);
  }

  private cancelRefresh(): void {
    if (this.refresh !== null) clearTimeout(this.refresh);
    this.refresh = null;
  }
}
