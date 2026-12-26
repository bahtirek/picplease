/** The small Try PicPlease card on the dead ends (code problems, Session ended). */
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { helperText } from '../../text';
import { HELPER } from './context';

@Component({
  selector: 'pic-promo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pp-promo' },
  template: `
    <span class="pp-promo__text"
      ><strong>{{ text.promoStrong }}</strong
      >{{ text.promoRest }}</span
    >
    <a class="pp-promo__link" [href]="askUrl">{{ text.tryPicPlease }}</a>
  `,
})
export class Promo {
  protected readonly text = helperText;
  protected readonly askUrl = inject(HELPER).askUrl;
}
