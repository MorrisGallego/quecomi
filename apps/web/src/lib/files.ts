/** Descarga un archivo generado en el dispositivo. */
export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  // Margen para que el navegador empiece la descarga antes de revocar.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** ¿Se puede compartir este archivo con la hoja nativa (WhatsApp, correo…)? */
export function canShareFile(file: File): boolean {
  return typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
}

/** Abre la hoja de compartir. Devuelve false si la persona la cerró sin compartir. */
export async function shareFile(file: File, title: string): Promise<boolean> {
  try {
    await navigator.share({ files: [file], title });
    return true;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return false;
    throw err;
  }
}
