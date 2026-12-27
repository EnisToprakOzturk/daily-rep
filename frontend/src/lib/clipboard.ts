/** Copies text that may still be on its way. Rejects when the browser refuses. */
export async function copyText(text: string | Promise<string>): Promise<void> {
  // WHY: Safari only allows clipboard writes during the tap. Waiting for the text ends the tap, so where
  // ClipboardItem exists it is handed the pending text instead of waiting first.
  if (typeof text !== 'string' && typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard.write === 'function') {
    const blob = text.then((t) => new Blob([t], { type: 'text/plain' }));
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    return;
  }
  await navigator.clipboard.writeText(await text);
}
