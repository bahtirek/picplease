/**
 * The QR screen (traveler-02-qr-code) and Nobody scanned on the same layout. The QR keeps the
 * screen on; the countdown is display only (the store asks the server at zero). ✕ opens the
 * Cancel sheet (native <dialog>, decision 12); on Nobody scanned it goes back to Home.
 */
import {
  afterNextRender,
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
import { formatLeft, isAnnounced, secondsLeft } from '../countdown';
import { TRAVELER } from './context';
import { BeachScene } from './scenes';

/** The faded code on Nobody scanned: the design's 25 × 25 pattern (no real link in it). */
const EXPIRED_PATTERN =
  'M0 0h7v1h-7zM12 0h1v1h-1zM18 0h7v1h-7zM0 1h1v1h-1zM6 1h1v1h-1zM8 1h2v1h-2zM12 1h1v1h-1zM15 1h1v1h-1zM18 1h1v1h-1zM24 1h1v1h-1zM0 2h1v1h-1zM2 2h3v1h-3zM6 2h1v1h-1zM14 2h2v1h-2zM18 2h1v1h-1zM20 2h3v1h-3zM24 2h1v1h-1zM0 3h1v1h-1zM2 3h3v1h-3zM6 3h1v1h-1zM8 3h1v1h-1zM11 3h1v1h-1zM13 3h4v1h-4zM18 3h1v1h-1zM20 3h3v1h-3zM24 3h1v1h-1zM0 4h1v1h-1zM2 4h3v1h-3zM6 4h1v1h-1zM8 4h2v1h-2zM11 4h3v1h-3zM18 4h1v1h-1zM20 4h3v1h-3zM24 4h1v1h-1zM0 5h1v1h-1zM6 5h1v1h-1zM11 5h2v1h-2zM18 5h1v1h-1zM24 5h1v1h-1zM0 6h7v1h-7zM8 6h1v1h-1zM11 6h1v1h-1zM13 6h1v1h-1zM18 6h7v1h-7zM9 7h1v1h-1zM14 7h1v1h-1zM16 7h1v1h-1zM0 8h2v1h-2zM4 8h2v1h-2zM7 8h1v1h-1zM9 8h2v1h-2zM12 8h6v1h-6zM20 8h1v1h-1zM24 8h1v1h-1zM1 9h1v1h-1zM4 9h1v1h-1zM7 9h1v1h-1zM11 9h1v1h-1zM13 9h4v1h-4zM20 9h1v1h-1zM22 9h1v1h-1zM0 10h1v1h-1zM3 10h2v1h-2zM6 10h5v1h-5zM13 10h2v1h-2zM16 10h4v1h-4zM21 10h3v1h-3zM2 11h2v1h-2zM7 11h4v1h-4zM13 11h2v1h-2zM17 11h3v1h-3zM23 11h1v1h-1zM0 12h1v1h-1zM2 12h3v1h-3zM7 12h4v1h-4zM12 12h2v1h-2zM15 12h1v1h-1zM22 12h1v1h-1zM24 12h1v1h-1zM1 13h1v1h-1zM4 13h1v1h-1zM7 13h1v1h-1zM11 13h1v1h-1zM14 13h5v1h-5zM20 13h1v1h-1zM24 13h1v1h-1zM1 14h1v1h-1zM3 14h1v1h-1zM6 14h1v1h-1zM11 14h2v1h-2zM15 14h10v1h-10zM0 15h1v1h-1zM3 15h3v1h-3zM7 15h1v1h-1zM9 15h1v1h-1zM13 15h3v1h-3zM23 15h1v1h-1zM0 16h1v1h-1zM3 16h1v1h-1zM5 16h1v1h-1zM8 16h2v1h-2zM12 16h1v1h-1zM14 16h3v1h-3zM19 16h1v1h-1zM21 16h1v1h-1zM24 16h1v1h-1zM11 17h2v1h-2zM14 17h3v1h-3zM20 17h1v1h-1zM22 17h1v1h-1zM24 17h1v1h-1zM0 18h7v1h-7zM10 18h1v1h-1zM13 18h2v1h-2zM17 18h4v1h-4zM22 18h2v1h-2zM0 19h1v1h-1zM6 19h1v1h-1zM9 19h2v1h-2zM12 19h2v1h-2zM15 19h4v1h-4zM20 19h2v1h-2zM0 20h1v1h-1zM2 20h3v1h-3zM6 20h1v1h-1zM8 20h1v1h-1zM10 20h1v1h-1zM15 20h1v1h-1zM17 20h1v1h-1zM21 20h1v1h-1zM23 20h1v1h-1zM0 21h1v1h-1zM2 21h3v1h-3zM6 21h1v1h-1zM8 21h4v1h-4zM18 21h1v1h-1zM20 21h2v1h-2zM23 21h2v1h-2zM0 22h1v1h-1zM2 22h3v1h-3zM6 22h1v1h-1zM9 22h1v1h-1zM12 22h3v1h-3zM16 22h2v1h-2zM19 22h4v1h-4zM0 23h1v1h-1zM6 23h1v1h-1zM10 23h1v1h-1zM15 23h3v1h-3zM24 23h1v1h-1zM0 24h7v1h-7zM9 24h3v1h-3zM13 24h1v1h-1zM15 24h2v1h-2zM18 24h5v1h-5z';

@Component({
  selector: 'pic-qr-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, BeachScene],
  host: { class: 'pp-screen pp-screen--accent' },
  template: `
    <div class="pp-backdrop"><pic-beach-scene /></div>
    <div class="pp-qr-page">
      <div class="pp-topbar">
        <button
          type="button"
          class="pp-icon-btn pp-icon-btn--glass"
          [attr.aria-label]="text.qr.cancel"
          (click)="close()"
        >
          <pic-icon name="close" [size]="20" [stroke]="2.4" />
        </button>
        @if (expired()) {
          <span class="pp-glass-chip">{{ text.nobodyScanned.expired }}</span>
        } @else {
          <span class="pp-glass-chip" aria-hidden="true">{{ text.qr.expiresIn(left()) }}</span>
          <span class="pp-visually-hidden" aria-live="polite">{{ spoken() }}</span>
        }
      </div>

      @if (expired()) {
        <h1 class="pp-title pp-title--qr">{{ text.nobodyScanned.title }}</h1>
        <p class="pp-lead pp-lead--accent">{{ text.nobodyScanned.body }}</p>
        <div class="pp-qr-card">
          <div class="pp-qr pp-qr--expired" aria-hidden="true">
            <svg viewBox="0 0 25 25" shape-rendering="crispEdges">
              <path fill="currentColor" [attr.d]="expiredPattern" />
            </svg>
          </div>
          <p class="pp-qr-status pp-qr-status--expired" role="status">
            <pic-icon name="clock" [size]="18" />
            {{ text.nobodyScanned.status }}
          </p>
        </div>
        <div class="pp-grow"></div>
        <button type="button" class="pp-btn pp-btn--light" (click)="ctx.actions.ask()">
          <pic-icon class="pp-btn__icon pp-btn__icon--ink" name="retry" [size]="22" />
          {{ text.nobodyScanned.tryAgain }}
        </button>
      } @else {
        <h1 class="pp-title pp-title--qr">{{ text.qr.title }}</h1>
        <p class="pp-lead pp-lead--accent">{{ text.qr.body }}</p>
        <div class="pp-qr-card">
          @if (qrSrc(); as src) {
            <img class="pp-qr" [src]="src" [attr.alt]="text.qr.codeLabel" />
          }
          @if (reconnecting()) {
            <p class="pp-qr-status pp-qr-status--warning" role="status" aria-live="polite">
              <pic-icon name="spinner" [size]="18" />
              {{ text.qr.reconnecting }}
            </p>
          } @else {
            <p class="pp-qr-status">
              <span class="pp-pulse-dot" aria-hidden="true"></span>
              {{ text.qr.waiting }}
            </p>
          }
        </div>
      }
    </div>

    <dialog
      #sheet
      class="pp-dialog"
      aria-labelledby="pp-cancel-title"
      aria-describedby="pp-cancel-body"
      (cancel)="onEsc($event)"
    >
      <div class="pp-dialog__panel">
        <div class="pp-dialog__handle" aria-hidden="true"></div>
        <div class="pp-dialog__icon pp-tone-danger" aria-hidden="true">
          <pic-icon name="qrCancel" [size]="30" />
        </div>
        <h2 id="pp-cancel-title" class="pp-dialog__title">{{ text.cancelSheet.title }}</h2>
        <p id="pp-cancel-body" class="pp-dialog__body">{{ text.cancelSheet.body }}</p>
        <div class="pp-dialog__actions">
          <button type="button" class="pp-dialog__primary" autofocus (click)="keep()">
            {{ text.cancelSheet.keep }}
          </button>
          <button
            type="button"
            class="pp-dialog__secondary pp-dialog__secondary--danger"
            (click)="cancelQr()"
          >
            {{ text.cancelSheet.cancel }}
          </button>
        </div>
      </div>
    </dialog>
  `,
})
export class QrScreen {
  protected readonly ctx = inject(TRAVELER);
  protected readonly text = travelerText;
  protected readonly expiredPattern = EXPIRED_PATTERN;
  protected readonly expired = computed(() => this.ctx.state().screen === 'nobodyScanned');
  protected readonly reconnecting = computed(() => this.ctx.state().reconnecting);
  protected readonly qrSrc = computed(() => {
    const qr = this.ctx.state().qr;
    return qr ? `data:image/png;base64,${qr.pngBase64}` : null;
  });
  private readonly now = signal(this.ctx.now());
  private readonly seconds = computed(() => {
    const qr = this.ctx.state().qr;
    return qr ? secondsLeft(qr.expiresAt, this.now()) : 0;
  });
  protected readonly left = computed(() => formatLeft(this.seconds()));
  /** What screen readers hear: set on show, then only at the announced times. */
  protected readonly spoken = signal('');
  private readonly sheet = viewChild<ElementRef<HTMLDialogElement>>('sheet');

  constructor() {
    const tick = setInterval(() => {
      this.now.set(this.ctx.now());
      if (isAnnounced(this.seconds())) this.spoken.set(travelerText.qr.expiresIn(this.left()));
    }, 1000);
    this.spoken.set(travelerText.qr.expiresIn(this.left()));

    effect(() => {
      if (this.ctx.state().screen === 'showingQR') this.ctx.wakeLock.acquire();
      else this.ctx.wakeLock.release();
    });
    inject(DestroyRef).onDestroy(() => {
      clearInterval(tick);
      this.ctx.wakeLock.release();
    });
    // Nobody scanned while the sheet is open: there is nothing left to cancel.
    effect(() => {
      if (this.expired()) this.keep();
    });
    afterNextRender(() => {
      // The panel fills the dialog, so only a tap on the backdrop lands on the dialog itself.
      const dialog = this.sheet()?.nativeElement;
      dialog?.addEventListener('click', (event) => {
        if (event.target === dialog) this.keep();
      });
    });
  }

  protected close(): void {
    if (this.expired()) this.ctx.actions.leaveExpired();
    else this.sheet()?.nativeElement.showModal();
  }

  /** Keep showing, Esc, a tap on the backdrop. */
  protected keep(): void {
    const dialog = this.sheet()?.nativeElement;
    if (dialog?.open) dialog.close();
  }

  protected cancelQr(): void {
    this.keep();
    this.ctx.actions.cancelAsking();
  }

  protected onEsc(event: Event): void {
    event.preventDefault();
    this.keep();
  }
}
