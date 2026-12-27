import { logger } from '../../lib/logger';
import { copyText } from '../../lib/clipboard';

export type ShareOutcome = 'shared' | 'downloaded' | 'cancelled';
type ShareApi = Pick<Navigator, 'share' | 'canShare'>;

// On the iPhone the share sheet is how a file reaches Files, Mail or a chat; desktop browsers fall back to a download.
export async function shareFile(file: File, nav: ShareApi = navigator): Promise<ShareOutcome> {
  if (typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file] });
      logger.debug('shareFile', 'shared', { name: file.name });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      throw err;
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    logger.debug('shareFile', 'downloaded', { name: file.name });
    return 'downloaded';
  } finally {
    // Deferred so the browser has started reading the blob before it is released.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

/** A message for a chat. Without a share sheet it is copied instead. */
export async function shareText(text: string, nav: Partial<Pick<Navigator, 'share'>> = navigator): Promise<'shared' | 'copied' | 'cancelled'> {
  if (typeof nav.share === 'function') {
    try {
      await nav.share({ text });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      throw err;
    }
  }
  await copyText(text);
  return 'copied';
}
