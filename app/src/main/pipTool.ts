import type { WebContents } from 'electron'

/**
 * Toggles Picture-in-Picture on the currently playing (or largest) video in the page.
 */
export async function togglePictureInPictureOnWebContents(
  contents: WebContents
): Promise<boolean> {
  if (!contents || contents.isDestroyed()) return false
  const url = contents.getURL()
  if (!/^https?:\/\//i.test(url)) return false

  const script = `(async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return true;
      }
      const videos = Array.from(document.querySelectorAll('video')).filter(
        (v) => v.readyState >= 2 && !v.disablePictureInPicture
      );
      if (videos.length === 0) return false;
      const playing = videos.find((v) => !v.paused && !v.ended);
      const target =
        playing ||
        videos.sort(
          (a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight
        )[0];
      if (!target || typeof target.requestPictureInPicture !== 'function') return false;
      await target.requestPictureInPicture();
      return true;
    } catch {
      return false;
    }
  })()`

  try {
    return Boolean(await contents.executeJavaScript(script, true))
  } catch {
    return false
  }
}
