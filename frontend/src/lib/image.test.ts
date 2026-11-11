import { describe, it, expect, vi, afterEach } from 'vitest';
import { resizeImage } from './image';
import { ValidationError } from './errors';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubCanvas(blob: Blob | null = new Blob(['x'], { type: 'image/jpeg' })) {
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: vi.fn() }),
    toBlob: (cb: (b: Blob | null) => void) => cb(blob),
  };
  vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLElement);
  return canvas;
}

describe('resizeImage', () => {
  it('scales 1600x1200 down to 800x600', async () => {
    const decode = vi.fn().mockResolvedValue({ width: 1600, height: 1200, close: vi.fn() });
    vi.stubGlobal('createImageBitmap', decode);
    const canvas = stubCanvas();
    const input = new Blob(['a']);
    const out = await resizeImage(input);
    expect(decode).toHaveBeenCalledWith(input, { imageOrientation: 'from-image' });
    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(600);
    expect(out.type).toBe('image/jpeg');
  });

  it('never upscales', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 400, height: 300, close: vi.fn() }));
    const canvas = stubCanvas();
    await resizeImage(new Blob(['a']));
    expect([canvas.width, canvas.height]).toEqual([400, 300]);
  });

  it('throws Unsupported image when decoding fails', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('bad')));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(resizeImage(new Blob(['a']))).rejects.toThrow(ValidationError);
    await expect(resizeImage(new Blob(['a']))).rejects.toThrow('Unsupported image');
  });

  it('throws ValidationError when toBlob yields null', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 10, height: 10, close: vi.fn() }));
    stubCanvas(null);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(resizeImage(new Blob(['a']))).rejects.toThrow(ValidationError);
  });
});
