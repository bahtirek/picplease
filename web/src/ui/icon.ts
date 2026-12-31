/** The design's line icons, drawn in currentColor (colors come from the global SCSS). */
import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type IconName =
  | 'camera'
  | 'cameraRound'
  | 'check'
  | 'checkCircle'
  | 'spinner'
  | 'cloudOff'
  | 'alert'
  | 'circle'
  | 'retry'
  | 'arrowRight'
  | 'phone'
  | 'upload'
  | 'codeInvalid'
  | 'people'
  | 'wifiOff'
  | 'shield'
  | 'qr'
  | 'qrCancel'
  | 'phoneCheck'
  | 'close'
  | 'clock'
  | 'download'
  | 'image'
  | 'pause'
  | 'trash'
  | 'external';

@Component({
  selector: 'pic-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pp-icon' },
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      [attr.stroke-width]="stroke()"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      [class.pp-spin]="name() === 'spinner'"
    >
      @switch (name()) {
        @case ('camera') {
          <svg:path d="M4 8h3l2-3h6l2 3h3v11H4z" />
          <svg:circle cx="12" cy="13" r="3.5" />
        }
        @case ('cameraRound') {
          <svg:path
            d="M3 8a2 2 0 0 1 2-2h2.5l1.5-2h6l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
          />
          <svg:circle cx="12" cy="13" r="3.5" />
        }
        @case ('check') {
          <svg:path d="M5 12l5 5 9-10" />
        }
        @case ('checkCircle') {
          <svg:circle cx="12" cy="12" r="9" />
          <svg:path d="M8.5 12.5l2.5 2.5 4.5-5" />
        }
        @case ('spinner') {
          <svg:path d="M12 3a9 9 0 1 0 9 9" />
        }
        @case ('cloudOff') {
          <svg:path d="M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 8a4 4 0 0 1 0 8" />
          <svg:path d="M3 3l18 18" />
        }
        @case ('alert') {
          <svg:circle cx="12" cy="12" r="9" />
          <svg:path d="M12 7.5v5.5M12 16.5v.5" />
        }
        @case ('circle') {
          <svg:circle cx="12" cy="12" r="9" />
        }
        @case ('retry') {
          <svg:path
            d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"
          />
        }
        @case ('arrowRight') {
          <svg:path d="M5 12h14M13 6l6 6-6 6" />
        }
        @case ('phone') {
          <svg:rect x="7" y="2.5" width="10" height="19" rx="2.5" />
          <svg:path d="M11 18.5h2" />
        }
        @case ('upload') {
          <svg:path d="M12 16V5M7 10l5-5 5 5M5 19h14" />
        }
        @case ('codeInvalid') {
          <svg:rect x="4" y="4" width="6" height="6" rx="1" />
          <svg:rect x="4" y="14" width="6" height="6" rx="1" />
          <svg:rect x="14" y="4" width="6" height="6" rx="1" />
          <svg:path d="M15 15l5 5M20 15l-5 5" />
        }
        @case ('people') {
          <svg:circle cx="9" cy="8" r="3.5" />
          <svg:path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
          <svg:path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 20a6.5 6.5 0 0 0-3-5.5" />
        }
        @case ('wifiOff') {
          <svg:path d="M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0" />
          <svg:circle cx="12" cy="19" r="1" />
          <svg:path d="M3 3l18 18" />
        }
        @case ('shield') {
          <svg:path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" />
          <svg:path d="M9 12l2 2 4-4" />
        }
        @case ('qr') {
          <svg:rect x="4" y="4" width="6" height="6" rx="1" />
          <svg:rect x="14" y="4" width="6" height="6" rx="1" />
          <svg:rect x="4" y="14" width="6" height="6" rx="1" />
          <svg:path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 20h2M20 14v2" />
        }
        @case ('qrCancel') {
          <svg:rect x="4" y="4" width="6" height="6" rx="1" />
          <svg:rect x="14" y="4" width="6" height="6" rx="1" />
          <svg:rect x="4" y="14" width="6" height="6" rx="1" />
          <svg:path d="M14 14h2v2M20 14v6h-4M14 18v2" />
        }
        @case ('phoneCheck') {
          <svg:rect x="7" y="2" width="10" height="20" rx="2" />
          <svg:path d="M10 12l2 2 3-4" />
        }
        @case ('close') {
          <svg:path d="M6 6l12 12M18 6L6 18" />
        }
        @case ('clock') {
          <svg:circle cx="12" cy="12" r="9" />
          <svg:path d="M12 7v5l3 2" />
        }
        @case ('download') {
          <svg:path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
        }
        @case ('image') {
          <svg:rect x="3" y="4" width="18" height="16" rx="3" />
          <svg:path d="M5 17l4.5-5 3.5 3.5 2.5-2.5L20 17" />
          <svg:circle cx="16" cy="9" r="1.5" />
        }
        @case ('pause') {
          <svg:circle cx="12" cy="12" r="9" />
          <svg:path d="M10 9v6M14 9v6" />
        }
        @case ('trash') {
          <svg:path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
        }
        @case ('external') {
          <svg:path
            d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
          />
        }
      }
    </svg>
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(16);
  readonly stroke = input(2.2);
}
