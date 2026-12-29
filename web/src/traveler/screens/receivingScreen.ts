/**
 * After the claim, one layout (traveler-state-connected, traveler-03-photos-received,
 * traveler-state-save-incomplete, traveler-state-photos-reconnecting, traveler-state-summary):
 * Connected until the first photo shows, then the grid with Arriving, not saved and saved tiles,
 * Save all (and Save on one photo: tap its tile), the Not saved yet and Reconnecting chips.
 * ✕ and Done open the Stop sheet (decision 23) and are hidden after Stop; the summary has Done and
 * Ask for more.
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
    @if (live()) {
      <div class="pp-receive-bar">
        <button
          type="button"
          class="pp-icon-btn pp-icon-btn--white"
          [attr.aria-label]="text.receiving.stop"
          [disabled]="checking()"
          (click)="openStop()"
        >
          <pic-icon name="close" [size]="20" [stroke]="2.4" />
        </button>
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
              @case ('ready') {
                <button
                  type="button"
                  class="pp-tile pp-tile--button"
                  [attr.aria-label]="text.receiving.tile.save(tile.n)"
                  [disabled]="saving()"
                  (click)="save(tile.photoId)"
                >
                  <img
                    class="pp-tile__img"
                    [src]="tile.url"
                    [alt]="
                      notSaved()
                        ? text.receiving.tile.notSaved(tile.n)
                        : text.receiving.tile.ready(tile.n)
                    "
                  />
                  @if (notSaved()) {
                    <span class="pp-tile__badge pp-tile__badge--unsaved" aria-hidden="true">
                      <pic-icon name="download" [size]="14" />
                    </span>
                  }
                </button>
              }
              @case ('saved') {
                <div class="pp-tile">
                  <img
                    class="pp-tile__img"
                    [src]="tile.url"
                    [alt]="text.receiving.tile.saved(tile.n)"
                  />
                  <span class="pp-tile__badge pp-tile__badge--saved" aria-hidden="true">
                    <pic-icon name="check" [size]="14" />
                  </span>
                </div>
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
  `,
})
export class ReceivingScreen {
  protected readonly ctx = inject(TRAVELER);
  protected readonly text = travelerText;

  private readonly screen = computed(() => this.ctx.state().screen);
  /** ✕ and Done show until Stop. */
  protected readonly live = computed(() => {
    const screen = this.screen();
    return screen === 'claimed' || screen === 'receiving';
  });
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

  /** The Stop check is running: ✕ and Done wait for it. */
  protected readonly checking = signal(false);
  protected readonly stopSheet = signal<StopCheck | null>(null);
  private readonly sheet = viewChild.required<ElementRef<HTMLDialogElement>>('sheet');
  private refresh: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    afterRenderEffect(() => {
      const open = this.stopSheet() !== null;
      const dialog = this.sheet().nativeElement;
      if (open && !dialog.open) dialog.showModal();
      else if (!open && dialog.open) dialog.close();
    });
    afterNextRender(() => {
      // The panel fills the dialog, so only a tap on the backdrop lands on the dialog itself.
      const dialog = this.sheet().nativeElement;
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) this.keep();
      });
    });
    // Stopped by the server, or the window closed, while the sheet is open: nothing left to stop.
    effect(() => {
      if (!this.live()) this.keep();
    });
    inject(DestroyRef).onDestroy(() => {
      this.cancelRefresh();
    });
  }

  protected save(photoId?: string): void {
    this.ctx.actions.save(photoId ? [photoId] : undefined);
  }

  /** ✕ and Done: no sheet once the helper finished and nothing uploads (Done stops at once). */
  protected async openStop(): Promise<void> {
    if (this.checking() || !this.live()) return;
    this.checking.set(true);
    let check: StopCheck;
    try {
      check = await this.ctx.actions.checkStop();
    } finally {
      this.checking.set(false);
    }
    if (!this.live()) return;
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
