/**
 * The photo grid (shooting) and Finish while photos with a URL still send (wrappingUp: Keep this
 * page open, no buttons). Banners, chips and the failed card come from the state.
 */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { helperText } from '../../text';
import { Brand } from '../../ui/brand';
import { HELPER } from './context';
import { Icon } from '../../ui/icon';
import { PhotoTile } from './photoTile';
import { SailScene } from './scenes';

@Component({
  selector: 'pic-shooting-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Brand, Icon, PhotoTile, SailScene],
  host: { class: 'pp-screen' },
  template: `
    <div class="pp-scene pp-scene--tall"><pic-sail-scene /></div>
    <pic-brand class="pp-header" />
    <section class="pp-sheet pp-sheet--grid" [class.pp-sheet--many]="s().photos.length > 3">
      @if (!s().online) {
        <div class="pp-banner pp-tone-warning" role="status" aria-live="polite">
          <pic-icon name="cloudOff" [size]="20" />
          <span>{{ t.offline }}</span>
        </div>
      }
      @if (keepOpen()) {
        <div class="pp-banner pp-tone-accent" role="status" aria-live="polite">
          <pic-icon name="phone" [size]="20" />
          <span>{{ t.keepOpen }}</span>
        </div>
      }
      <h1 class="pp-title pp-title--grid">{{ t.title }}</h1>
      <div class="pp-chips" role="status" aria-live="polite">
        @if (u().sent > 0) {
          <span class="pp-chip pp-chip--sent"
            ><pic-icon name="check" [size]="14" [stroke]="3" />{{ t.sent(u().sent) }}</span
          >
        }
        @if (u().sending > 0) {
          <span class="pp-chip pp-chip--sending"
            ><pic-icon name="spinner" [size]="14" [stroke]="3" />{{ t.sending(u().sending) }}</span
          >
        }
        @if (u().waiting > 0) {
          <span class="pp-chip pp-chip--waiting"
            ><pic-icon name="cloudOff" [size]="14" />{{ t.waiting(u().waiting) }}</span
          >
        }
        @if (u().failed > 0) {
          <span class="pp-chip pp-chip--failed"
            ><pic-icon name="circle" [size]="14" />{{ t.failed(u().failed) }}</span
          >
        }
      </div>
      <div class="pp-grid">
        @for (photo of s().photos; track photo.id) {
          <pic-photo-tile [photo]="photo" [url]="ctx.thumbUrl(photo.id)" />
        }
      </div>
      <div class="pp-grow"></div>
      @if (!wrapping()) {
        @if (u().failed > 0) {
          <div class="pp-failed" role="alert">
            <span class="pp-failed__text"
              ><strong>{{ t.failedStrong(u().failed) }}</strong
              >{{ t.failedRest }}</span
            >
            <button type="button" class="pp-btn-small" (click)="ctx.actions.retryFailed()">
              <pic-icon name="retry" />{{ t.retry }}
            </button>
          </div>
        } @else if (!s().online) {
          <p class="pp-hint">{{ t.offlineHint }}</p>
        } @else if (s().full) {
          <p class="pp-hint pp-hint--full" role="status">
            <strong>{{ t.fullStrong(maxInFlight()) }}</strong>{{ t.fullRest }}
          </p>
        } @else if (ctx.appleMobile) {
          <p class="pp-hint">
            {{ text.usePhotoBefore }}<strong>{{ text.usePhoto }}</strong>
          </p>
        }
        <button
          type="button"
          class="pp-btn"
          [disabled]="s().full || s().preparing"
          [attr.aria-busy]="s().preparing || null"
          (click)="ctx.actions.openCamera()"
        >
          <pic-icon class="pp-btn__icon" name="camera" [size]="22" />
          {{ t.takeAnother }}
        </button>
        <button type="button" class="pp-btn-outline" (click)="ctx.actions.finishTapped()">
          {{ t.finish }}
        </button>
      }
    </section>
  `,
})
export class ShootingScreen {
  protected readonly ctx = inject(HELPER);
  protected readonly text = helperText;
  protected readonly t = helperText.shooting;
  protected readonly s = this.ctx.state;
  protected readonly u = computed(() => this.s().uploads);
  protected readonly wrapping = computed(() => this.s().screen === 'wrappingUp');
  protected readonly keepOpen = computed(() => this.wrapping() || this.s().keepOpen);
  protected readonly maxInFlight = computed(() => this.s().session?.limits.maxInFlight ?? 5);
}
