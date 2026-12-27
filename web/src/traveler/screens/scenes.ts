/**
 * The traveler's illustrations, copied from designs/screens (decision 11: the inline fill and
 * stroke styles became f-* and s-* classes in styles/base.scss). Decorative, so aria-hidden.
 */
import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Home: mountains by a lake, with balloons (traveler-01-home). */
@Component({
  selector: 'pic-home-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pp-scene-art' },
  template: `
    <svg preserveAspectRatio="xMidYMax slice" viewBox="0 0 390 360" aria-hidden="true">
      <rect class="f-art-22" width="390" height="360" />
      <circle cx="282" cy="150" r="48" fill="#FFF1B8" />
      <g class="pp-drift-x f-white">
        <ellipse cx="200" cy="78" rx="34" ry="11" />
        <ellipse cx="214" cy="68" rx="18" ry="13" />
        <ellipse cx="190" cy="70" rx="13" ry="9" />
        <ellipse cx="62" cy="168" rx="30" ry="9" />
        <ellipse cx="74" cy="160" rx="14" ry="10" />
      </g>
      <path
        class="f-art-15"
        d="M0 232 L62 170 L112 206 L172 140 L240 202 L300 160 L390 216 V360 H0 Z"
      />
      <path
        class="f-art-12"
        d="M0 262 L82 200 L142 246 L212 184 L292 252 L342 222 L390 246 V360 H0 Z"
      />
      <path class="f-white" d="M212 184 L197 198 L205 197 L212 204 L219 197 L227 199 Z" />
      <path class="f-white" d="M82 200 L70 210 L77 210 L82 215 L88 209 L94 210 Z" />
      <rect class="f-art-05" y="282" width="390" height="78" />
      <rect class="f-white" x="236" y="300" width="70" height="3" rx="1.5" opacity="0.45" />
      <rect class="f-white" x="258" y="312" width="40" height="3" rx="1.5" opacity="0.45" />
      <g class="f-ink-deep">
        <polygon points="12,296 28,248 44,296" />
        <polygon points="36,298 54,236 72,298" />
        <polygon points="66,296 80,256 94,296" />
      </g>
      <g class="pp-float">
        <g transform="translate(96 98)">
          <path
            class="f-art-17"
            d="M0 -26 C16 -26 26 -14 26 0 C26 14 12 24 6 30 L-6 30 C-12 24 -26 14 -26 0 C-26 -14 -16 -26 0 -26 Z"
          />
          <path
            class="f-art-20"
            d="M0 -26 C8 -26 10 -10 10 0 C10 14 6 24 3 30 L-3 30 C-6 24 -10 14 -10 0 C-10 -10 -8 -26 0 -26 Z"
          />
          <path class="s-ink-deep" d="M-6 30 L-5 40 M6 30 L5 40" stroke-width="1.5" />
          <rect class="f-art-10" x="-6" y="40" width="12" height="9" rx="2" />
        </g>
      </g>
      <g class="pp-float2">
        <g transform="translate(326 58) scale(0.55)">
          <path
            class="f-accent"
            d="M0 -26 C16 -26 26 -14 26 0 C26 14 12 24 6 30 L-6 30 C-12 24 -26 14 -26 0 C-26 -14 -16 -26 0 -26 Z"
          />
          <path
            class="f-highlight"
            d="M0 -26 C8 -26 10 -10 10 0 C10 14 6 24 3 30 L-3 30 C-6 24 -10 14 -10 0 C-10 -10 -8 -26 0 -26 Z"
          />
          <path class="s-ink-deep" d="M-6 30 L-5 40 M6 30 L5 40" stroke-width="2" />
          <rect class="f-art-10" x="-6" y="40" width="12" height="9" rx="2" />
        </g>
      </g>
    </svg>
  `,
})
export class HomeScene {}

/** QR and Nobody scanned: the beach behind the whole screen (traveler-02-qr-code). */
@Component({
  selector: 'pic-beach-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pp-scene-art' },
  template: `
    <svg preserveAspectRatio="xMidYMax slice" viewBox="0 0 390 844" aria-hidden="true">
      <rect class="f-accent" width="390" height="844" />
      <g class="pp-twinkle f-white" opacity="0.7">
        <circle cx="40" cy="96" r="1.6" />
        <circle cx="120" cy="40" r="1.2" />
        <circle cx="350" cy="120" r="1.6" />
        <circle cx="250" cy="70" r="1.2" />
        <circle cx="196" cy="210" r="1.4" />
      </g>
      <circle class="f-art-19" cx="300" cy="646" r="58" />
      <rect class="f-art-03" y="630" width="390" height="120" />
      <path
        class="pp-wave s-art-07"
        d="M30 656 h60 M150 672 h80 M270 662 h70 M60 694 h90"
        stroke-width="4"
        stroke-linecap="round"
      />
      <path d="M0 726 Q200 690 390 732 V844 H0 Z" fill="#FFD6A5" />
      <path
        class="s-art-10"
        d="M58 844 Q50 764 88 700"
        fill="none"
        stroke-width="9"
        stroke-linecap="round"
      />
      <g class="pp-sway">
        <g class="f-art-02" transform="translate(88 700) scale(1.35) translate(-88 -700)">
          <path d="M88 700 Q60 668 22 684 Q58 678 88 700 Z" />
          <path d="M88 700 Q76 660 40 652 Q74 668 88 700 Z" />
          <path d="M88 700 Q104 660 140 662 Q106 672 88 700 Z" />
          <path d="M88 700 Q124 684 150 704 Q118 694 88 700 Z" />
          <path d="M88 700 Q96 670 86 640 Q82 674 88 700 Z" />
        </g>
      </g>
      <path
        class="s-art-10"
        d="M352 844 Q356 790 334 752"
        fill="none"
        stroke-width="7"
        stroke-linecap="round"
      />
      <g class="pp-sway">
        <g class="f-art-01" transform="translate(334 752) scale(1.35) translate(-334 -752)">
          <path d="M334 752 Q312 728 284 740 Q312 736 334 752 Z" />
          <path d="M334 752 Q350 724 378 728 Q352 734 334 752 Z" />
          <path d="M334 752 Q330 724 342 704 Q338 730 334 752 Z" />
        </g>
      </g>
    </svg>
  `,
})
export class BeachScene {}

/** Connected: the city at night (traveler-state-connected). */
@Component({
  selector: 'pic-night-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pp-scene-art' },
  template: `
    <svg preserveAspectRatio="xMidYMax slice" viewBox="0 -90 390 320" aria-hidden="true">
      <rect class="f-art-04" y="-90" width="390" height="320" />
      <g class="pp-twinkle f-white" opacity="0.75">
        <circle cx="60" cy="-60" r="1.5" />
        <circle cx="170" cy="-30" r="1.2" />
        <circle cx="250" cy="-66" r="1.4" />
        <circle cx="340" cy="-20" r="1.2" />
        <circle cx="120" cy="-10" r="1.2" />
      </g>
      <g class="pp-float">
        <circle cx="300" cy="96" r="20" fill="#FFF1B8" />
        <circle class="f-art-04" cx="309" cy="89" r="17" />
      </g>
      <g class="pp-twinkle f-white" opacity="0.75">
        <circle cx="40" cy="110" r="1.5" />
        <circle cx="150" cy="84" r="1.2" />
        <circle cx="220" cy="120" r="1.5" />
        <circle cx="360" cy="140" r="1.2" />
        <circle cx="100" cy="140" r="1.2" />
      </g>
      <g class="f-art-06">
        <rect x="0" y="160" width="44" height="70" />
        <rect x="40" y="140" width="30" height="90" />
        <rect x="96" y="150" width="40" height="80" />
        <rect x="200" y="136" width="34" height="94" />
        <rect x="250" y="156" width="46" height="74" />
        <rect x="330" y="146" width="60" height="84" />
      </g>
      <path class="f-ink-deep" d="M160 230 V150 L176 112 L192 150 V230 Z" />
      <rect class="f-ink-deep" x="174" y="92" width="4" height="22" />
      <g class="f-ink-deep">
        <rect x="10" y="186" width="52" height="44" />
        <rect x="66" y="172" width="40" height="58" />
        <rect x="118" y="190" width="46" height="40" />
        <rect x="198" y="178" width="50" height="52" />
        <rect x="254" y="196" width="40" height="34" />
        <rect x="300" y="182" width="56" height="48" />
        <rect x="356" y="200" width="34" height="30" />
      </g>
      <g class="f-highlight">
        <rect x="22" y="196" width="6" height="8" rx="1" />
        <rect x="40" y="208" width="6" height="8" rx="1" />
        <rect x="78" y="184" width="6" height="8" rx="1" />
        <rect x="90" y="200" width="6" height="8" rx="1" />
        <rect x="170" y="170" width="6" height="8" rx="1" />
        <rect x="210" y="190" width="6" height="8" rx="1" />
        <rect x="230" y="204" width="6" height="8" rx="1" />
        <rect x="314" y="194" width="6" height="8" rx="1" />
        <rect x="334" y="206" width="6" height="8" rx="1" />
      </g>
    </svg>
  `,
})
export class NightScene {}
