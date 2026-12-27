/** One photo in the grid: its thumbnail and a corner badge (sent, sending, waiting, didn't send). */
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { helperText } from '../../text';
import type { PhotoView } from '../uploader';
import { Icon, type IconName } from '../../ui/icon';

const BADGE: Record<PhotoView['status'], IconName> = {
  sent: 'check',
  sending: 'spinner',
  waiting: 'cloudOff',
  failed: 'alert',
};

@Component({
  selector: 'pic-photo-tile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { class: 'pp-tile', '[class.pp-tile--failed]': "photo().status === 'failed'" },
  template: `
    @if (url(); as src) {
      <img class="pp-tile__img" [src]="src" [alt]="label()" />
    } @else {
      <span class="pp-tile__img" role="img" [attr.aria-label]="label()"></span>
    }
    @if (photo().status === 'failed') {
      <span class="pp-tile__dim"></span>
    }
    <span class="pp-tile__badge" [class]="'pp-tile__badge--' + photo().status">
      <pic-icon
        [name]="badge()"
        [stroke]="photo().status === 'sent' || photo().status === 'sending' ? 3 : 2.2"
      />
    </span>
  `,
})
export class PhotoTile {
  readonly photo = input.required<PhotoView>();
  readonly url = input<string | undefined>(undefined);
  protected readonly badge = computed(() => BADGE[this.photo().status]);
  protected readonly label = computed(() => {
    const { n, status } = this.photo();
    return helperText.tile[status](n);
  });
}
