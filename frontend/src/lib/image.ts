import { ValidationError } from './errors';
import { logger } from './logger';

export async function resizeImage(file: Blob, maxPx = 800, quality = 0.8): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    // Explicit so EXIF-rotated iPhone photos are not stored sideways.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (err) {
    logger.error('resizeImage', err, { size: file.size, type: file.type });
    throw new ValidationError('Unsupported image');
  }

  try {
    // Never upscale: photos are stored for display only, so enlarging just wastes bytes.
    const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ValidationError('Unsupported image');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) throw new ValidationError('Unsupported image');
    return blob;
  } catch (err) {
    logger.error('resizeImage', err, { size: file.size, type: file.type });
    throw err instanceof ValidationError ? err : new ValidationError('Unsupported image');
  } finally {
    // Releases decoded pixels immediately; large phone photos are tens of MB in memory.
    bitmap.close?.();
  }
}
