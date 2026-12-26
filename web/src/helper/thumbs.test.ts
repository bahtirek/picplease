import { describe, expect, it, vi } from 'vitest';
import { ThumbUrls } from './thumbs';

describe('ThumbUrls', () => {
  it('makes one URL per photo and revokes the ones that left', () => {
    let n = 0;
    const api = {
      createObjectURL: vi.fn(() => `blob:${String(++n)}`),
      revokeObjectURL: vi.fn(),
    };
    const urls = new ThumbUrls(api);
    const a = { id: 'a', thumb: new Blob() };
    const b = { id: 'b', thumb: new Blob() };
    urls.sync([a, b]);
    urls.sync([a, b]);
    expect(api.createObjectURL).toHaveBeenCalledTimes(2);
    expect(urls.get('a')).toBe('blob:1');
    urls.sync([b]);
    expect(api.revokeObjectURL).toHaveBeenCalledWith('blob:1');
    expect(urls.get('a')).toBeUndefined();
    urls.clear();
    expect(api.revokeObjectURL).toHaveBeenCalledWith('blob:2');
  });
});
