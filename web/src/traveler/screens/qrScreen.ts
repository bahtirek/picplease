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
            <pic-icon name="qr" [size]="200" [stroke]="1.6" />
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
