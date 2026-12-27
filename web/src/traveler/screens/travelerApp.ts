/** The traveler's root component: one screen from the state. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TRAVELER } from './context';
import { HomeScreen } from './homeScreen';
import { QrScreen } from './qrScreen';
import { ReceivingScreen } from './receivingScreen';

@Component({
  selector: 'pic-app',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HomeScreen, QrScreen, ReceivingScreen],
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
        <pic-receiving-screen />
      }
    }
  `,
})
export class TravelerApp {
  private readonly ctx = inject(TRAVELER);
  /** After the claim, one screen: Connected, receiving, stopped and the summary. */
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
        return 'receiving';
    }
  });
}
