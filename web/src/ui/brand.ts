/** The logo (designs/PicPlease-pin.svg) and the PicPlease wordmark at the top of every screen. */
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { sharedText } from '../text';

@Component({
  selector: 'pic-brand',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pp-brand' },
  template: `
    <svg class="pp-brand__logo" viewBox="80 185 303 404" aria-hidden="true">
      <ellipse class="pp-brand__shadow" cx="231.5" cy="564.5" rx="116.5" ry="23.5" />
      <circle class="pp-brand__aperture" cx="232.78" cy="332.92" r="101.14" />
      <path
        class="pp-brand__pin"
        fill-rule="evenodd"
        d="M80.10 336.63A151.29 151.29 0 0 1 382.68 336.63C382.68 356.63 372.73 388.67 351.64 416.06C321.21 455.60 285.06 499.76 245.02 541.61C239.36 547.52 237.52 550.61 231.39 550.61C225.26 550.61 223.42 547.52 217.77 541.61C177.72 499.76 141.58 455.60 111.14 416.06C90.05 388.67 80.10 356.63 80.10 336.63ZM180.80 339.70L140.04 304.02A97.14 97.14 0 0 1 206.90 239.30Q212.99 237.82 211.10 243.80ZM205.52 295.60L222.09 246.04Q225.42 236.06 235.94 235.84A97.14 97.14 0 0 1 308.94 272.63ZM284.02 335.12L318.15 371.87Q320.58 374.49 318.99 377.69A97.14 97.14 0 0 1 258.24 426.67Q253.96 427.73 255.32 423.54ZM259.40 374.95L245.40 421.67Q243.05 429.52 234.88 430.04A97.14 97.14 0 0 1 161.18 398.58ZM258.94 292.82L307.67 284.52Q316.15 283.07 320.23 290.64A97.14 97.14 0 0 1 324.88 363.82ZM208.05 377.55L160.77 388.20Q153.98 389.73 150.11 383.93A97.14 97.14 0 0 1 137.31 314.98Z"
      />
    </svg>
    <span class="pp-brand__name">{{ text.brand }}</span>
  `,
})
export class Brand {
  protected readonly text = sharedText;
}
