/** All sent: the celebration scene and the Try PicPlease card. */
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { helperText } from '../../text';
import { Brand } from '../../ui/brand';
import { HELPER } from './context';
import { Icon } from '../../ui/icon';
import { PartyScene } from './scenes';

@Component({
  selector: 'pic-thanks-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Brand, Icon, PartyScene],
  host: { class: 'pp-screen pp-screen--party' },
  template: `
    <pic-party-scene class="pp-party-art" />
    <div class="pp-party">
      <pic-brand class="pp-brand--light" />
      <div class="pp-party__hero" role="status" aria-live="polite">
        <div class="pp-party__badge pp-pop" aria-hidden="true">
          <pic-icon name="check" [size]="44" [stroke]="2.6" />
        </div>
        <h1 class="pp-party__title">{{ t.title }}</h1>
        <p class="pp-party__body">{{ t.body }}</p>
      </div>
      <div class="pp-grow"></div>
      <section class="pp-promo-card">
        <h2 class="pp-promo-card__title">{{ t.promoTitle }}</h2>
        <p class="pp-promo-card__body">{{ t.promoBody }}</p>
        <a class="pp-promo-card__link" [href]="askUrl">
          {{ text.tryPicPlease }}
          <pic-icon name="arrowRight" [size]="20" [stroke]="2.4" />
        </a>
      </section>
    </div>
  `,
})
export class ThanksScreen {
  protected readonly text = helperText;
  protected readonly t = helperText.thanks;
  protected readonly askUrl = inject(HELPER).askUrl;
}
