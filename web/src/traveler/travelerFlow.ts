/** Traveler flow entry at /ask (lazy chunk). Placeholder until slices A3 to A5. */
import { ChangeDetectionStrategy, Component, provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

@Component({
  selector: 'pic-app',
  template: '<main></main>',
  host: { 'data-flow': 'traveler' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TravelerApp {}

export async function startTraveler(): Promise<void> {
  await bootstrapApplication(TravelerApp, { providers: [provideZonelessChangeDetection()] });
}
