import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCameraInput } from './cameraInput';

describe('cameraInput', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  function setup() {
    const picked = vi.fn();
    const cancelled = vi.fn();
    const camera = createCameraInput(document, { picked, cancelled });
    const input = document.querySelector('input') as HTMLInputElement;
    return { camera, input, picked, cancelled };
  }

  it('is a camera file input, hidden without display:none', () => {
    const { input } = setup();
    expect(input.type).toBe('file');
    expect(input.accept).toBe('image/*');
    expect(input.getAttribute('capture')).toBe('environment');
    expect(input.className).toBe('pp-visually-hidden');
    expect(input.hasAttribute('style')).toBe(false);
  });

  it('opens with a click and reports the photo', () => {
    const { camera, input, picked } = setup();
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    camera.open();
    expect(click).toHaveBeenCalledTimes(1);
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    expect(picked).toHaveBeenCalledWith(file);
  });

  it('reports a cancel, and a change with no file as a cancel', () => {
    const { input, cancelled } = setup();
    input.dispatchEvent(new Event('cancel'));
    Object.defineProperty(input, 'files', { value: [], configurable: true });
    input.dispatchEvent(new Event('change'));
    expect(cancelled).toHaveBeenCalledTimes(2);
  });
});
