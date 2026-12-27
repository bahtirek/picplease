/** The traveler's root component: one screen from the state. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ConnectedScreen } from './connectedScreen';
import { TRAVELER } from './context';
import { HomeScreen } from './homeScreen';
import { QrScreen } from './qrScreen';

@Component({
  selector: 'pic-app',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ConnectedScreen, HomeScreen, QrScreen],
  host: { 'data-flow': 'traveler' },
  template: `
    @switch (view()) {
      @case ('home') {
        <pic-home-screen />
      }
      @case ('qr') {
        <pic-qr-screen />
      }
      @default {
        <pic-connected-screen />
      }
    }
  `,
})
export class TravelerApp {
  private readonly ctx = inject(TRAVELER);
  /** Until slice A5, every screen after the claim shows Connected. */
  protected readonly view = computed(() => {
    switch (this.ctx.state().screen) {
      case 'opening':
      case 'home':
      case 'creating':
      case 'createFailed':
        return 'home';
      case 'showingQR':
      case 'nobodyScanned':
        return 'qr';
      default:
        return 'connected';
    }
  });
}
