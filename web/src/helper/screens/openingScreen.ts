/** While the claim runs: spinner, skeleton rows and a disabled Open camera. */
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { helperText } from '../../text';
import { Brand } from '../../ui/brand';
import { Icon } from '../../ui/icon';
import { TownScene } from './scenes';

@Component({
  selector: 'pic-opening-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Brand, Icon, TownScene],
  host: { class: 'pp-screen' },
  template: `
    <div class="pp-scene"><pic-town-scene /></div>
    <pic-brand class="pp-header" />
    <section class="pp-sheet pp-sheet--state" role="status" aria-live="polite">
      <div class="pp-state-icon pp-tone-accent" aria-hidden="true">
        <pic-icon name="spinner" [size]="30" />
      </div>
      <h1 class="pp-title pp-title--state">{{ text.opening.title }}</h1>
      <p class="pp-lead">{{ text.opening.body }}</p>
      <div class="pp-skeleton" aria-hidden="true">
        <div class="pp-skeleton__row pp-shimmer"></div>
        <div class="pp-skeleton__row pp-shimmer pp-delay-1"></div>
        <div class="pp-skeleton__row pp-shimmer pp-delay-2"></div>
      </div>
      <div class="pp-grow"></div>
      <button type="button" class="pp-btn" disabled>
        <pic-icon class="pp-btn__icon pp-btn__icon--plain" name="cameraRound" [size]="24" />
        {{ text.intro.openCamera }}
      </button>
    </section>
  `,
})
export class OpeningScreen {
  protected readonly text = helperText;
}
