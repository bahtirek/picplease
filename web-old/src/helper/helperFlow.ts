/** Helper flow entry (lazy chunk). Placeholder until slice A2 moves the helper page here. */
import { ChangeDetectionStrategy, Component, provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import type { ParsedLink } from '../linkParser';

@Component({
  selector: 'pic-app',
  template: '<main></main>',
  host: { 'data-flow': 'helper' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HelperApp {}

// A2: claim with link.sessionId and link.secret.
export async function startHelper(_link: ParsedLink): Promise<void> {
  await bootstrapApplication(HelperApp, { providers: [provideZonelessChangeDetection()] });
}
