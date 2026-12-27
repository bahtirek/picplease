/**
 * The full-screen dead ends over the town scene: code not valid, code already used, Can't connect
 * (Try again), and Session ended (with how many photos arrived).
 */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { helperText } from '../../text';
import { Brand } from '../../ui/brand';
import { HELPER } from './context';
import { Icon, type IconName } from '../../ui/icon';
import { Promo } from './promo';
import { TownScene } from './scenes';

type Kind = 'invalid' | 'used' | 'unreachable' | 'ended';

interface View {
  icon: IconName;
  tone: 'accent' | 'warning' | 'danger';
  title: string;
  body: string;
  live: 'polite' | 'assertive';
}

const VIEWS: Record<Kind, View> = {
  invalid: { icon: 'codeInvalid', tone: 'danger', live: 'assertive', ...helperText.codeInvalid },
  used: { icon: 'people', tone: 'accent', live: 'polite', ...helperText.codeUsed },
  unreachable: {
    icon: 'wifiOff',
    tone: 'warning',
    live: 'assertive',
    title: helperText.unreachable.title,
    body: helperText.unreachable.body,
  },
  ended: {
    icon: 'checkCircle',
    tone: 'accent',
    live: 'polite',
    title: helperText.ended.title,
    body: helperText.ended.body,
  },
};

@Component({
  selector: 'pic-problem-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Brand, Icon, Promo, TownScene],
  host: { class: 'pp-screen' },
  template: `
    <div class="pp-scene"><pic-town-scene /></div>
    <pic-brand class="pp-header" />
    <section class="pp-sheet pp-sheet--state" role="status" [attr.aria-live]="view().live">
      <div class="pp-state-icon" [class]="'pp-tone-' + view().tone" aria-hidden="true">
        <pic-icon [name]="view().icon" [size]="30" />
      </div>
      <h1 class="pp-title pp-title--state">{{ view().title }}</h1>
      <p class="pp-lead">
        {{ view().body }}
        @if (kind() === 'ended') {
          @if (sent() > 0) {
            <strong>{{ text.ended.reached(sent()) }}</strong>
          }
          {{ text.ended.rest }}
        }
      </p>
      <div class="pp-grow"></div>
      @if (kind() === 'unreachable') {
        <button type="button" class="pp-btn" (click)="ctx.actions.retryClaim()">
          <pic-icon class="pp-btn__icon pp-btn__icon--plain" name="retry" [size]="24" />
          {{ text.unreachable.tryAgain }}
        </button>
      } @else {
        <pic-promo />
      }
    </section>
  `,
})
export class ProblemScreen {
  protected readonly ctx = inject(HELPER);
  protected readonly text = helperText;
  protected readonly kind = computed<Kind>(() => {
    const state = this.ctx.state();
    return state.screen === 'ended' ? 'ended' : (state.codeProblem ?? 'invalid');
  });
  protected readonly view = computed(() => VIEWS[this.kind()]);
  protected readonly sent = computed(() => this.ctx.state().uploads.sent);
}
