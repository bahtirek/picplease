/**
 * After the claim (traveler-state-connected): Connected!, Still taking photos… and the waiting
 * tiles. Save, Done and Stop come with the receiving screen in slice A5.
 */
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { travelerText } from '../../text';
import { NightScene } from './scenes';

@Component({
  selector: 'pic-connected-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NightScene],
  host: { class: 'pp-screen' },
  template: `
    <div class="pp-scene pp-scene--night"><pic-night-scene /></div>
    <section class="pp-sheet" role="status" aria-live="polite">
      <h1 class="pp-title">{{ text.connected.title }}</h1>
      <p class="pp-chip pp-chip--pending pp-chip--lead">
        <span class="pp-chip__dot" aria-hidden="true"></span>
        {{ text.connected.taking }}
      </p>
      <div class="pp-grid pp-grid--waiting" aria-hidden="true">
        <div class="pp-tile-waiting pp-shimmer"></div>
        <div class="pp-tile-waiting pp-shimmer pp-delay-1"></div>
        <div class="pp-tile-waiting pp-shimmer pp-delay-2"></div>
      </div>
      <div class="pp-grow"></div>
      <p class="pp-hint">{{ text.connected.hint }}</p>
    </section>
  `,
})
export class ConnectedScreen {
  protected readonly text = travelerText;
}
