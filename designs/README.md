# PicPlease screens: handoff for Angular (themeable)

PicPlease lets a traveler get their photo taken by a stranger using the stranger's phone. There are two flows:

- **Traveler:** the person who wants the photo. They show a QR code, and the photos arrive on their phone.
- **Helper:** the stranger. They scan the QR code, take photos in the browser (no app install), and the photos go to the traveler. Nothing stays on the helper's phone.

Both flows are web pages in the same Angular app.

## What's in this folder

| Path | What it is |
|---|---|
| `screens/traveler-01-home.html` | Home: explains the app, "Ask for a photo" |
| `screens/traveler-02-qr-code.html` | QR code to show the helper, with the expiry countdown |
| `screens/traveler-03-photos-received.html` | Photos arriving live, "Save all to Photos" |
| `screens/helper-01-intro.html` | What the helper sees after scanning: "Open camera" |
| `screens/helper-02-sending.html` | Shots being sent, "Take another" / "Finish" |
| `screens/helper-03-all-sent.html` | Thank-you screen with a "Try PicPlease" promo |
| `screens/modal-traveler-cancel-qr.html` | Modal: ✕ on the QR screen before anyone scans |
| `screens/modal-traveler-stop-arriving.html` | Modal: Done while photos are still arriving |
| `screens/modal-traveler-stop-taking.html` | Modal: Done while the helper may still be shooting |
| `screens/modal-helper-still-uploading.html` | Modal: helper taps Finish while uploads run |
| `themes.css` | **All colors.** Seven themes as CSS variables, switched with `data-theme` |
| `themes.json` | Theme ids and display names (for a theme picker) |
| `tokens.css` | Non-color tokens: type, radii, sizes |
| `preview.html` | Open in a browser: all screens and modals with a theme dropdown |
| `screenshots/*.mint.png` | Each screen at 2× in Pastel Mint (390 × 844 frame). Use these as the visual target. |
| `screenshots/themes-overview.png` | Home in all seven themes |

The HTML files are the **source of truth for exact values**: spacing, font sizes, SVG illustrations and animations. All styles are inline, so the agent can read each value directly. Open them in a browser to see the animations.

## Instructions for the coding agent

1. **Angular 17+:** standalone components, signals, the new control flow (`@if`, `@for`), SCSS and `OnPush`.
2. **Tokens and themes first:** copy `themes.css` and `tokens.css` into `src/styles/` and import both in `styles.scss`. **Never hard-code a color.** Every color in the screens is already a `var(--pp-…)`, so keep it that way. See *Theming* below.
3. **Build in this order, checking each against its PNG before moving on:**
   1. Shared components (below)
   2. Traveler: Home → QR code → Photos received
   3. Helper: Intro → Sending → All sent
4. **Illustrations are assets. Don't redraw them.** Copy each illustration `<svg>` as-is from the HTML into its own component (e.g. `home-illustration.component.ts` with an inline template) or a `.svg` file in `assets/`. Keep their CSS animation classes.
5. **Animations:** the keyframes are in each file's `<style>`: `ppFloat`, `ppDriftX`, `ppPulse`, `ppSpin`, `ppSway`, `ppTwinkle`, `ppWave` and others. Put them all in a global `_animations.scss`. Use plain CSS (no `@angular/animations` needed) and keep the `prefers-reduced-motion` rule.
6. **Layout:**
   - Mobile-first. The 390 px frame is the reference, but layouts must flex with the screen width.
   - Use `100dvh`, and respect safe areas with `env(safe-area-inset-*)`.
   - The illustration sits at the top, and a white sheet with 32px top corners slides over it. All sent is the exception: the card floats over a full-screen scene.
7. **Fonts:** Bricolage Grotesque (weight 800) and Inter (400–700). Load them with `<link>` from Google Fonts or self-host them with `@fontsource`.
8. **Lazy-load each flow:** the traveler and helper flows are separate route groups, so the helper (who arrives from a QR scan, often on slow mobile data) downloads as little as possible.

### Shared components to extract

- `pp-button`: 60px high with a 20px radius and an optional leading or trailing icon. Variants:
  - `dark`: ink background, white text ("Ask for a photo", "Open camera", "Take another")
  - `accent`: accent background, `--pp-on-accent` text ("Save all to Photos", "Try PicPlease")
  - `outline`: white background with an ink border ("Finish")
  - `text`: no background ("Ask for more")
- `pp-icon-button`: 44px circle (the close ✕ on QR and Photos).
- `pp-chip`: small pill with an optional dot or icon. Used for "Still taking photos…", "Expires in 4:32", the privacy chip, "✓ 2 sent" and "⟳ 1 sending".
- `pp-sheet`: the white content sheet that overlaps the illustration.
- `pp-photo-tile`: a square thumbnail with a 16px radius. It has an `arriving` state (traveler: dashed border, spinner, "Arriving") and a corner badge, `sent` ✓ or `sending` spinner (helper).
- `pp-steps`: the 3-step "how it works" strip on traveler Home.
- `pp-step-list`: the numbered vertical list on helper Intro.
- `pp-brand`: the small logo tile plus the "PicPlease" wordmark used in headers.

## Theming

Every color comes from a CSS variable defined in `themes.css`, so switching theme means changing **one attribute**: `<html data-theme="ocean">`. There's no rebuild and no reload.

**Themes:** `violet` (used when no `data-theme` is set), `ocean`, `sunset`, `forest`, `lilac`, `peach` and `mint`. Each theme reproduces its page on the design canvas exactly; this was checked pixel by pixel for every screen.

**Variables**
- **Semantic UI tokens:** use these in components.
  - Brand: `--pp-accent`, `--pp-accent-ink`, `--pp-accent-soft`, `--pp-accent-deep`.
  - Text on the accent color: `--pp-on-accent`, `--pp-on-accent-muted`, `--pp-on-accent-glass`. Bold themes use white text on the accent; the pastel themes use dark text. That's why these tokens exist.
  - Text: `--pp-ink`, `--pp-ink-deep`, `--pp-text-2`, `--pp-text-3`.
  - Surfaces: `--pp-surface` to `--pp-surface-4`, `--pp-border`, `--pp-white`.
  - Highlight: `--pp-highlight`, `--pp-highlight-soft`, `--pp-on-highlight`.
- **Illustration colors:** `--pp-art-01` … `--pp-art-23`. These are used only inside the illustration SVGs, so the scenes recolor with the theme. The Violet block in `themes.css` notes each one's original color.
- A few colors stay literal because they're the same in every theme (e.g. sun yellow).

**SVG rule:** inside the illustrations, colors are set with `style="fill: var(--pp-art-05)"`, not `fill="var(…)"` attributes. Keep that form when moving SVGs into Angular templates: CSS variables work reliably in `style` and CSS, and less reliably in presentation attributes.

**Angular theme service (suggested)**

```ts
// theme.service.ts
import { Injectable, effect, signal, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';

export const THEMES = ['violet', 'ocean', 'sunset', 'forest', 'lilac', 'peach', 'mint'] as const;
export type Theme = typeof THEMES[number];
const KEY = 'pp-theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private doc = inject(DOCUMENT);
  readonly theme = signal<Theme>(this.initial());

  constructor() {
    effect(() => {
      const t = this.theme();
      this.doc.documentElement.dataset['theme'] = t;
      try { localStorage.setItem(KEY, t); } catch {}
      // keep the browser UI color in step with the theme
      const accent = getComputedStyle(this.doc.documentElement).getPropertyValue('--pp-accent').trim();
      this.doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', accent);
    });
  }

  set(t: Theme) { this.theme.set(t); }

  private initial(): Theme {
    let saved: string | null = null;
    try { saved = localStorage.getItem(KEY); } catch {}
    return (THEMES as readonly string[]).includes(saved ?? '') ? (saved as Theme) : 'mint';
  }
}
```

- Set the default theme in `index.html` as well (`<html data-theme="mint">`), so the first paint is right before Angular boots.
- The default can also come from an environment file, if you want to ship one fixed theme per build.
- Whether users get a theme picker is a product decision. The service works either way.

**Adding a theme later:** copy one `[data-theme]` block in `themes.css`, give it a new id and change the values. Nothing else changes.

## Modals

All four use one component: **`pp-sheet-dialog`**, a bottom sheet.
- **Look:** it floats 12px from the screen edges, with a 32px radius, a grab handle, a 64px icon tile, a title, body text, an optional progress box, a primary dark button and a secondary text button. The screen behind is dimmed to `rgba(22, 18, 31, 0.48)`.
- **Destructive actions:** the secondary button turns red (`--pp-danger`), and the icon tile turns red for Cancel QR code.
- **Building it:** use the Angular CDK Dialog (`@angular/cdk/dialog`) or a native `<dialog>`, since either handles focus trapping and the Esc key for you.
  - Move focus to the **primary (safe) button** when the sheet opens, and return it to the trigger when it closes.
  - Esc, a tap on the backdrop or a swipe down all mean the safe action (Keep waiting, Keep showing, Wait).
  - Use `role="dialog"`, `aria-modal`, and `aria-labelledby` / `aria-describedby` on the title and body. These are already in the HTML.
- **Animation:** the sheet slides up (`ppSheetUp`, 350ms) and the backdrop fades in (`ppFade`). Both stop under reduced motion.

| Modal | When it shows | Primary (safe) | Secondary |
|---|---|---|---|
| **Cancel this QR code?** | Traveler taps ✕ on the QR screen and no one has scanned yet | Keep showing | **Cancel QR code** (red): ends the session, back to Home |
| **Photos are still arriving** | Traveler taps Done (or ✕) while ≥1 upload is in flight | Keep waiting | **Stop session** (red): stops the session; photos still in flight won't arrive |
| **Stop the session?** | Traveler taps Done (or ✕) while the helper is connected but nothing is uploading | Keep waiting | **Stop session** (red): received photos stay; the helper sees the session ended |
| **Photos still sending** | Helper taps Finish while uploads are running | Wait | **Finish anyway**: ends the helper's session; uploads that already reserved a slot still complete |

**Which stop modal?**
- Uploads in flight → **Photos are still arriving**.
- Helper connected, nothing uploading → **Stop the session?**
- Helper already finished and nothing in flight → **no modal**: Done just closes.

**Live content:** the progress box ("1 photo left · 2 of 3") updates live from the upload/SSE state. If the last upload finishes while the modal is open, close the modal and carry on as if the user had chosen the safe action. On the helper's side, that means going to All sent.


## Helper: errors and edge cases

| File | Scenario | When it happens | What the helper sees | Action |
|---|---|---|---|---|
| `helper-state-opening` | **Opening** | The page is loading or checking the code | Full screen: spinner and skeleton rows; Open camera is disabled | — |
| `helper-state-code-invalid` | **Code not valid** | Wrong, unknown, expired or cancelled code. **These look the same on purpose**, so the screen reveals nothing about which codes exist. | Full screen, red: "This code doesn't work" and ask for a new QR code | Try PicPlease promo |
| `helper-state-code-used` | **Code already used** | Someone else scanned this code first | Full screen, friendly: "Someone else is already helping" | Try PicPlease promo |
| `helper-state-no-connection` | **No connection at start** | Nothing comes back while checking the code, or the server fails | Full screen, amber: "Can't connect" | **Try again** (re-checks the code) |
| `helper-state-session-ended` | **Session ended** | The traveler tapped Stop, or the server ended an idle session (2 minutes without photos) | Full screen: "The session has ended", with how many photos arrived and a reminder that nothing is saved on this phone | Try PicPlease promo |
| `helper-state-offline` | **Offline while shooting** | The connection drops on Sending | Amber banner above the title, a "1 waiting" chip, and a cloud badge on waiting tiles. Take another stays on: photos queue in IndexedDB. | Sends by itself when back online |
| `helper-state-limit` | **5 photos already sending** | 5 uploads are in flight (the server's limit) | Take another is disabled, with a note: "5 photos are sending. You can take another in a moment." | Re-enables when one finishes |
| `helper-state-upload-failed` | **Upload failed** | A photo still fails after about 1 minute of retries | Red badge and dimmed tile, a "1 didn't send" chip, and a red card | **Retry** (retries all failed photos) |
| `helper-state-keep-open` | **Keep this open** | The helper switches away (`visibilitychange` → hidden) while photos are sending | Accent banner: "Keep this page open until your photos are sent." Show it when they come back, and keep it while uploads remain. Also set a `beforeunload` warning while uploads are in flight. | Hides when all are sent |
| `modal-helper-photo-rejected` | **Photo rejected** | The photo is more than about 60 seconds old (picked from the gallery) | Bottom-sheet modal: "Take a new photo" | **Open camera** / Cancel |
| `modal-helper-photo-unreadable` | **Photo can't be read** | `createImageBitmap` or the canvas fails (a broken file, or a format the browser can't read) | Bottom-sheet modal: "This photo can't be sent" | **Open camera** / Cancel |

**Rules**
- **Full-screen states** (Opening, Code not valid, Code already used, No connection, Session ended) replace the Intro sheet and keep the illustration. Dead ends always offer the **Try PicPlease** promo, so there's still somewhere to go.
- **Sending-screen states** keep the photo grid visible, so the helper never loses track of what has been sent. They combine: for example, offline plus Keep this open shows both banners, with offline on top.
- **The two photo modals** appear over whatever screen is showing. On the first photo, that's the Intro screen. The rejected photo is never uploaded, and it isn't kept in IndexedDB.
- **Color by tone:**
  - Accent for neutral states.
  - `--pp-warning` / `--pp-warning-soft` for problems that will fix themselves (offline, no connection).
  - `--pp-danger` / `--pp-danger-soft` for things that need action or can't be fixed (failed upload, invalid code).
- **Announcements:** full-screen states use `role="status"`, with `aria-live="assertive"` for Code not valid and No connection. Banners and chips are `aria-live="polite"`, and the failed-upload card is `role="alert"`.
- **Session ended while photos are in flight:** photos that already reserved a slot still finish in the 10-minute grace period. Show Session ended once they're done.
- **Finish with failed photos:** ask first with the "Photos still sending" modal, changing its copy to say how many didn't send. Then end the session.

## Accessibility

- Every illustration is `aria-hidden="true"`.
- The QR code has an `aria-label`.
- Icon buttons have labels ("Cancel", "Stop session").
- Photo tiles have labels like "Photo 3, sending".
- The countdown, the photo count and the sent/sending counts are announced politely (`aria-live="polite"`), but not every second: the countdown once a minute, then at 0:30 and 0:10.
- Tap targets are at least 44px.

## Not in this handoff (still to design)

- Traveler: a session ended by the server while the traveler waits (idle timeout)
