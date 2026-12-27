/**
 * Home (traveler-01-home) and its states: opening (a reload is checking the stored session, the
 * button waits), creating (spinner) and createFailed (the alert in place of the steps, Try again).
 * On Android with the app installed the Get the app card becomes Open the app (traveler-state-open-app).
 */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { travelerText } from '../../text';
import { Brand } from '../../ui/brand';
import { Icon } from '../../ui/icon';
import { TRAVELER } from './context';
import { HomeScene } from './scenes';

@Component({
  selector: 'pic-home-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Brand, Icon, HomeScene],
  host: { class: 'pp-screen' },
  template: `
    <div class="pp-scene pp-scene--home"><pic-home-scene /></div>
    <pic-brand class="pp-header pp-brand--large" />
    <section class="pp-sheet pp-sheet--home">
      <h1 class="pp-title pp-title--home">{{ text.home.title }}</h1>
      <p class="pp-chip pp-chip--sent pp-chip--lead">
        <pic-icon name="shield" />
        {{ text.home.privacy }}
      </p>
      @if (screen() === 'createFailed') {
        <p class="pp-alert" role="alert">
          <pic-icon name="alert" [size]="20" />
          <span
            ><strong>{{ text.createFailed.strong }}</strong
            >{{ failure() }}</span
          >
        </p>
      } @else {
        <ol class="pp-how" [attr.aria-label]="text.home.stepsLabel">
          @for (step of text.home.steps; track $index) {
            <li class="pp-how__step">
              <span class="pp-how__icon"
                ><pic-icon [name]="stepIcons[$index] ?? 'qr'" [size]="17"
              /></span>
              <span class="pp-how__text">{{ step }}</span>
            </li>
          }
        </ol>
      }
      <div class="pp-grow"></div>
      <button
        type="button"
        class="pp-btn"
        [disabled]="busy()"
        [attr.aria-busy]="busy() || null"
        (click)="ctx.actions.ask()"
      >
        @switch (screen()) {
          @case ('creating') {
            <pic-icon class="pp-btn__icon pp-btn__icon--plain" name="spinner" [size]="22" />
            {{ text.home.creating }}
          }
          @case ('createFailed') {
            <pic-icon class="pp-btn__icon pp-btn__icon--plain" name="retry" [size]="22" />
            {{ text.home.tryAgain }}
          }
          @default {
            <pic-icon class="pp-btn__icon" name="camera" [size]="22" />
            {{ text.home.ask }}
          }
        }
      </button>
      @if (ctx.appInstalled()) {
        <div class="pp-open-app">
          <span class="pp-open-app__text"
            ><strong>{{ text.home.appInstalled }}</strong
            >{{ text.home.appInstalledBody }}</span
          >
          <a class="pp-open-app__link" [href]="ctx.openAppUrl">
            <pic-icon name="external" />
            {{ text.home.openApp }}
          </a>
        </div>
      } @else if (ctx.appStoreUrl || ctx.playStoreUrl) {
        <div class="pp-get-app">
          <span class="pp-get-app__title">{{ text.home.getApp }}</span>
          <div class="pp-get-app__links">
            @if (ctx.appStoreUrl; as url) {
              <a class="pp-get-app__link" [href]="url">{{ text.home.appStore }}</a>
            }
            @if (ctx.playStoreUrl; as url) {
              <a class="pp-get-app__link" [href]="url">{{ text.home.googlePlay }}</a>
            }
          </div>
        </div>
      }
    </section>
  `,
})
export class HomeScreen {
  protected readonly ctx = inject(TRAVELER);
  protected readonly text = travelerText;
  protected readonly stepIcons = ['qr', 'camera', 'phoneCheck'] as const;
  protected readonly screen = computed(() => this.ctx.state().screen);
  protected readonly busy = computed(() => {
    const screen = this.screen();
    return screen === 'opening' || screen === 'creating';
  });
  protected readonly failure = computed(() =>
    this.ctx.state().createError === 'RATE_LIMITED'
      ? travelerText.createFailed.rateLimited
      : travelerText.createFailed.connection,
  );
}
