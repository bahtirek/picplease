/**
 * The bottom sheets on a native <dialog> (decision 12): Photo rejected, Photo can't be read, and
 * Photos still sending (or, with failed photos, Some photos didn't send). showModal traps focus and
 * moves it to the autofocus (safe) button; closing returns it to the trigger. Esc and a tap on the
 * backdrop mean the safe action.
 */
import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { helperText } from '../../text';
import { unsent } from '../state';
import { HELPER } from './context';
import { Icon } from '../../ui/icon';

@Component({
  selector: 'pic-sheet-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    <dialog
      #dialog
      class="pp-dialog"
      aria-labelledby="pp-dialog-title"
      aria-describedby="pp-dialog-body"
      (cancel)="onCancel($event)"
    >
      <div class="pp-dialog__panel">
        <div class="pp-dialog__handle" aria-hidden="true"></div>
        @switch (sheet()) {
          @case (photoSheet()) {
            <div class="pp-dialog__icon pp-tone-accent" aria-hidden="true">
              <pic-icon [name]="photoView().icon" [size]="30" />
            </div>
            <h2 id="pp-dialog-title" class="pp-dialog__title">{{ photoView().title }}</h2>
            <p id="pp-dialog-body" class="pp-dialog__body">{{ photoView().body }}</p>
            <div class="pp-dialog__actions">
              <button
                type="button"
                class="pp-dialog__primary"
                autofocus
                (click)="ctx.actions.openCamera()"
              >
                {{ text.sheetOpenCamera }}
              </button>
              <button
                type="button"
                class="pp-dialog__secondary"
                (click)="ctx.actions.dismissSheet()"
              >
                {{ text.sheetCancel }}
              </button>
            </div>
          }
          @case ('finishPending') {
            @if (failed() > 0) {
              <div class="pp-dialog__icon pp-tone-accent" aria-hidden="true">
                <pic-icon name="alert" [size]="30" />
              </div>
              <h2 id="pp-dialog-title" class="pp-dialog__title">{{ text.finishFailed.title }}</h2>
              <p id="pp-dialog-body" class="pp-dialog__body">
                {{ text.finishFailed.body(failed()) }}
              </p>
              <div class="pp-dialog__actions">
                <button type="button" class="pp-dialog__primary" autofocus (click)="retry()">
                  {{ text.finishFailed.retry }}
                </button>
                <button
                  type="button"
                  class="pp-dialog__secondary"
                  (click)="ctx.actions.finishAnyway()"
                >
                  {{ text.finishFailed.finishAnyway }}
                </button>
              </div>
            } @else {
              <div class="pp-dialog__icon pp-tone-accent" aria-hidden="true">
                <pic-icon name="upload" [size]="30" />
              </div>
              <h2 id="pp-dialog-title" class="pp-dialog__title">{{ text.finishPending.title }}</h2>
              <p id="pp-dialog-body" class="pp-dialog__body">{{ text.finishPending.body }}</p>
              <div class="pp-progress">
                <div class="pp-progress__row">
                  <pic-icon name="spinner" [size]="18" [stroke]="3" />
                  <span class="pp-progress__left">{{ text.finishPending.left(left()) }}</span>
                  <span class="pp-progress__count">{{
                    text.finishPending.progress(sent(), total())
                  }}</span>
                </div>
                <progress
                  class="pp-progress__bar"
                  [value]="sent()"
                  [max]="total()"
                  [attr.aria-label]="text.finishPending.progressLabel"
                ></progress>
              </div>
              <div class="pp-dialog__actions">
                <button
                  type="button"
                  class="pp-dialog__primary"
                  autofocus
                  (click)="ctx.actions.dismissSheet()"
                >
                  {{ text.finishPending.wait }}
                </button>
                <button
                  type="button"
                  class="pp-dialog__secondary"
                  (click)="ctx.actions.finishAnyway()"
                >
                  {{ text.finishPending.finishAnyway }}
                </button>
              </div>
              <p class="pp-dialog__note">{{ text.finishPending.note }}</p>
            }
          }
        }
      </div>
    </dialog>
  `,
})
export class SheetDialog {
  protected readonly ctx = inject(HELPER);
  protected readonly text = helperText;
  protected readonly sheet = computed(() => this.ctx.state().sheet);
  /** The photo sheets share one layout; the @case matches whichever of the two is open. */
  protected readonly photoSheet = computed(() => {
    const sheet = this.sheet();
    return sheet === 'photoRejected' || sheet === 'photoUnreadable' ? sheet : 'none';
  });
  protected readonly photoView = computed(() =>
    this.sheet() === 'photoUnreadable'
      ? { icon: 'alert' as const, ...helperText.photoUnreadable }
      : { icon: 'cameraRound' as const, ...helperText.photoRejected },
  );
  protected readonly failed = computed(() => this.ctx.state().uploads.failed);
  protected readonly sent = computed(() => this.ctx.state().uploads.sent);
  protected readonly left = computed(() => unsent(this.ctx.state()));
  protected readonly total = computed(() => this.sent() + this.left());
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterRenderEffect(() => {
      const open = this.sheet() !== null;
      const dialog = this.dialog().nativeElement;
      if (open && !dialog.open) dialog.showModal();
      else if (!open && dialog.open) dialog.close();
    });
    afterNextRender(() => {
      // The panel fills the dialog, so only a tap on the backdrop lands on the dialog itself.
      const dialog = this.dialog().nativeElement;
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) this.ctx.actions.dismissSheet();
      });
    });
  }

  protected onCancel(event: Event): void {
    // Esc: the safe action, and the state closes the dialog.
    event.preventDefault();
    this.ctx.actions.dismissSheet();
  }

  protected retry(): void {
    this.ctx.actions.retryFailed();
    this.ctx.actions.dismissSheet();
  }
}
