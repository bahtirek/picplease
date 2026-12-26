/** The logo tile and the PicPlease wordmark at the top of every screen. */
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { helperText } from '../../text';
import { Icon } from './icon';

@Component({
  selector: 'pic-brand',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { class: 'pp-brand' },
  template: `
    <span class="pp-brand__tile"><pic-icon name="camera" /></span>
    <span class="pp-brand__name">{{ text.brand }}</span>
  `,
})
export class Brand {
  protected readonly text = helperText;
}
