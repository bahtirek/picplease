/**
 * The hidden file input that opens the phone's camera app (docs/web/plan.md, decision 9). It is
 * visually hidden, not display:none, because some mobile browsers refuse to open a hidden input.
 */
import type { CameraInput, PickedFile } from './flow';

export interface CameraInputHandlers {
  picked(file: PickedFile): void;
  /** The camera app was closed without a photo. */
  cancelled(): void;
}

export function createCameraInput(doc: Document, handlers: CameraInputHandlers): CameraInput {
  const input = doc.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.setAttribute('capture', 'environment');
  input.className = 'pp-visually-hidden';
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) handlers.picked(file);
    else handlers.cancelled();
  });
  input.addEventListener('cancel', () => {
    handlers.cancelled();
  });
  doc.body.appendChild(input);
  return {
    open() {
      // The same photo twice in a row must still fire change.
      input.value = '';
      input.click();
    },
  };
}
