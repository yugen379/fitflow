/**
 * Hand the user a file. In a browser that is a normal download; inside the
 * Android app it is the system Share sheet (save to Drive / Files, email, chat).
 *
 * Why not just an <a download>: Android's WebView silently ignores a download
 * that starts from a blob: URL, so the old export showed "Data exported" while
 * no file existed anywhere on the phone.
 */
import { Capacitor } from '@capacitor/core';

export type SaveResult = 'downloaded' | 'shared';

export const saveTextFile = async (filename: string, mime: string, text: string): Promise<SaveResult> => {
  if (Capacitor.isNativePlatform()) {
    const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ]);
    // Cache is private to the app and needs no storage permission.
    const written = await Filesystem.writeFile({ path: filename, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    try {
      await Share.share({ title: filename, dialogTitle: filename, url: written.uri });
    } catch (e) {
      // Closing the sheet without choosing anything is not a failure.
      if (!/cancel/i.test(String((e as Error)?.message ?? e))) throw e;
    }
    return 'shared';
  }
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  // Firefox only follows a click on an anchor that is in the document, and
  // revoking synchronously after click() can cancel a download the browser
  // has not started reading yet. Attach, click, then revoke on the next turn.
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 0);
  return 'downloaded';
};
