/** The helper's root component: one screen from the state, and the sheet dialog over it. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { HELPER } from './context';
import { IntroScreen } from './introScreen';
import { OpeningScreen } from './openingScreen';
import { ProblemScreen } from './problemScreen';
import { SheetDialog } from './sheetDialog';
import { ShootingScreen } from './shootingScreen';
import { ThanksScreen } from './thanksScreen';

@Component({
  selector: 'pic-app',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IntroScreen, OpeningScreen, ProblemScreen, SheetDialog, ShootingScreen, ThanksScreen],
  host: { 'data-flow': 'helper' },
  template: `
    @switch (screen()) {
      @case ('opening') {
        <pic-opening-screen />
      }
      @case ('intro') {
        <pic-intro-screen />
      }
      @case ('thanks') {
        <pic-thanks-screen />
      }
      @case ('codeProblem') {
        <pic-problem-screen />
      }
      @case ('ended') {
        <pic-problem-screen />
      }
      @default {
        <pic-shooting-screen />
      }
    }
    <pic-sheet-dialog />
  `,
})
export class HelperApp {
  private readonly ctx = inject(HELPER);
  protected readonly screen = computed(() => this.ctx.state().screen);
}
