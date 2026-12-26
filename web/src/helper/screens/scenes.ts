/**
 * The design's illustrations, copied from designs/screens (decision 11: the inline fill and
 * stroke styles became f-* and s-* classes in styles/helper.scss). Decorative, so aria-hidden.
 */
import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Intro, Opening and the full-screen states: the town by the sea. */
@Component({
  selector: 'pic-town-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pp-scene-art' },
  template: `
    <svg preserveAspectRatio="xMidYMax slice" viewBox="0 0 390 300" aria-hidden="true">
      <rect class="f-art-13" width="390" height="300" />
      <circle class="f-art-23" cx="322" cy="82" r="30" />
      <g class="pp-drift-x f-white">
        <ellipse cx="190" cy="96" rx="32" ry="10" />
        <ellipse cx="204" cy="86" rx="16" ry="12" />
        <ellipse cx="80" cy="130" rx="26" ry="8" />
      </g>
      <rect class="f-art-05" y="196" width="390" height="104" />
      <path
        class="s-art-08"
        d="M286 220 h50 M250 240 h40 M320 258 h50"
        stroke-width="4"
        stroke-linecap="round"
      />
      <g class="pp-bob">
        <path class="f-art-17" d="M300 214 L340 214 L334 222 L306 222 Z" />
        <path class="f-white" d="M320 186 V212 H304 Z" />
      </g>
      <path d="M0 158 Q110 112 236 170 L262 300 H0 Z" fill="#FFD6A5" />
      <g class="f-white">
        <rect x="30" y="160" width="40" height="34" rx="3" />
        <rect x="82" y="148" width="34" height="46" rx="3" />
        <rect x="128" y="168" width="44" height="30" rx="3" />
        <rect x="60" y="210" width="48" height="36" rx="3" />
        <rect x="132" y="216" width="38" height="34" rx="3" />
        <rect x="182" y="194" width="34" height="34" rx="3" />
      </g>
      <g class="f-art-05">
        <path d="M82 148 A17 17 0 0 1 116 148 Z" />
        <path d="M128 168 A12 12 0 0 1 152 168 Z" />
        <path d="M182 194 A17 17 0 0 1 216 194 Z" />
      </g>
      <g class="f-ink-deep">
        <rect x="44" y="176" width="10" height="18" rx="5" />
        <rect x="94" y="168" width="10" height="12" rx="2" />
        <rect x="142" y="180" width="8" height="10" rx="2" />
        <rect x="78" y="226" width="10" height="20" rx="5" />
        <rect x="146" y="230" width="8" height="10" rx="2" />
        <rect x="194" y="208" width="10" height="20" rx="5" />
      </g>
      <g class="f-art-02">
        <ellipse cx="20" cy="190" rx="7" ry="22" />
        <ellipse cx="122" cy="200" rx="6" ry="18" />
        <ellipse cx="228" cy="230" rx="7" ry="20" />
      </g>
    </svg>
  `,
})
export class TownScene {}

/** The photo grid: the sailboat. */
@Component({
  selector: 'pic-sail-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pp-scene-art' },
  template: `
    <svg preserveAspectRatio="xMidYMax slice" viewBox="0 -110 390 360" aria-hidden="true">
      <rect class="f-art-21" y="-110" width="390" height="360" />
      <g class="pp-drift-x f-white">
        <ellipse cx="290" cy="-46" rx="30" ry="9" />
        <ellipse cx="304" cy="-56" rx="15" ry="11" />
        <ellipse cx="70" cy="-20" rx="24" ry="7" />
      </g>
      <circle class="f-art-19" cx="304" cy="96" r="36" />
      <g class="pp-drift-x f-white">
        <ellipse cx="96" cy="108" rx="34" ry="10" />
        <ellipse cx="110" cy="98" rx="17" ry="12" />
        <ellipse cx="230" cy="70" rx="24" ry="8" />
      </g>
      <path
        class="pp-float s-ink-deep"
        d="M60 80 q6 -6 12 0 q6 -6 12 0 M150 120 q5 -5 10 0 q5 -5 10 0"
        fill="none"
        stroke-width="2"
        stroke-linecap="round"
      />
      <rect class="f-art-05" y="158" width="390" height="92" />
      <path
        class="s-art-08"
        d="M20 182 h60 M120 196 h70 M250 186 h60 M60 214 h80 M300 210 h60"
        stroke-width="4"
        stroke-linecap="round"
      />
      <g class="pp-bob">
        <path class="s-ink-deep" d="M196 92 V164" stroke-width="3" />
        <path class="f-white" d="M194 98 V160 H148 Z" />
        <path class="f-art-20" d="M199 104 V160 H236 Z" />
        <path class="f-art-17" d="M140 166 H252 L236 184 H156 Z" />
      </g>
    </svg>
  `,
})
export class SailScene {}

/** All sent: the full-screen celebration. */
@Component({
  selector: 'pic-party-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pp-scene-art' },
  template: `
    <svg preserveAspectRatio="xMidYMax slice" viewBox="0 0 390 844" aria-hidden="true">
      <rect class="f-accent" width="390" height="844" />
      <g class="pp-twinkle f-white" opacity="0.7">
        <circle cx="40" cy="120" r="1.6" />
        <circle cx="350" cy="200" r="1.4" />
        <circle cx="70" cy="320" r="1.2" />
        <circle cx="330" cy="330" r="1.6" />
      </g>
      <path
        class="s-white"
        d="M30 150 Q160 70 300 92"
        fill="none"
        stroke-width="2"
        stroke-dasharray="5 7"
        stroke-linecap="round"
        opacity="0.7"
      />
      <path class="pp-float f-white" d="M300 92 l20 -6 l-4 6 l4 6 z M306 86 l-6 -10 l6 2 l8 6 z" />
      <g class="pp-drift">
        <rect
          class="f-highlight"
          x="110"
          y="150"
          width="8"
          height="4"
          rx="1"
          transform="rotate(30 114 152)"
        />
        <rect
          class="f-art-18"
          x="270"
          y="170"
          width="8"
          height="4"
          rx="1"
          transform="rotate(-20 274 172)"
        />
        <rect
          class="f-art-23"
          x="96"
          y="240"
          width="8"
          height="4"
          rx="1"
          transform="rotate(60 100 242)"
        />
        <rect
          class="f-highlight"
          x="292"
          y="250"
          width="8"
          height="4"
          rx="1"
          transform="rotate(-50 296 252)"
        />
      </g>
      <path class="f-art-18" d="M0 470 Q195 400 390 470 V844 H0 Z" />
      <circle class="f-art-23" cx="195" cy="506" r="78" />
      <path class="f-art-14" d="M0 524 Q100 476 200 522 T390 512 V844 H0 Z" />
      <path class="f-art-11" d="M0 586 Q120 536 232 590 T390 574 V844 H0 Z" />
      <path class="f-ink-deep" d="M0 648 Q140 596 262 654 T390 642 V844 H0 Z" />
    </svg>
  `,
})
export class PartyScene {}
