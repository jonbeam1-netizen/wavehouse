// Hands a file to the browser to save (a song file, a WAV export): a temporary link that is
// clicked once and thrown away. The one place the screens make a download.

/**
 * @param {string} name   the file name offered
 * @param {Blob} blob
 * @returns {void}
 */
export function startDownload(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before the link's data is let go.
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
