/** Before the first photo: what happens, and Open camera. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { helperText } from '../../text';
import { Brand } from '../../ui/brand';
import { HELPER } from './context';
import { Icon } from '../../ui/icon';
import { TownScene } from './scenes';

@Component({
  selector: 'pic-intro-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Brand, Icon, TownScene],
  host: { class: 'pp-screen' },
  template: `
    <div class="pp-scene"><pic-town-scene /></div>
    <pic-brand class="pp-header" />
    <section class="pp-sheet">
      <h1 class="pp-title">{{ text.intro.title }}</h1>
      <p class="pp-lead">{{ text.intro.body }}</p>
      <ol class="pp-steps">
        @for (step of text.intro.steps; track $index) {
          <li class="pp-steps__item">
            <span class="pp-steps__n">{{ $index + 1 }}</span>
            <span class="pp-steps__text">{{ step }}</span>
          </li>
        }
      </ol>
      <div class="pp-grow"></div>
      @if (ctx.appleMobile) {
        <p class="pp-hint">
          {{ text.usePhotoBefore }}<strong>{{ text.usePhoto }}</strong>
        </p>
      }
      <button
        type="button"
        class="pp-btn"
        [disabled]="preparing()"
        [attr.aria-busy]="preparing() || null"
        (click)="ctx.actions.openCamera()"
      >
        <pic-icon class="pp-btn__icon" name="camera" [size]="22" />
        {{ text.intro.openCamera }}
      </button>
    </section>
  `,
})
export class IntroScreen {
  protected readonly ctx = inject(HELPER);
  protected readonly text = helperText;
  protected readonly preparing = computed(() => this.ctx.state().preparing);
}
