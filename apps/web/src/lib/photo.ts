export const PHOTO_MAX = 1600;
export const THUMB_MAX = 320;

/** Escala (w, h) para que el lado mayor no supere `max`, sin ampliar. */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

async function encode(source: ImageBitmap, max: number, quality: number): Promise<Blob> {
  const { w, h } = fitWithin(source.width, source.height, max);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D no disponible');
  ctx.drawImage(source, 0, 0, w, h);
  const toBlob = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  // Safari antiguo no codifica WebP: se cae a JPEG.
  const webp = await toBlob('image/webp');
  if (webp && webp.type === 'image/webp') return webp;
  const jpeg = await toBlob('image/jpeg');
  if (!jpeg) throw new Error('No se pudo codificar la imagen');
  return jpeg;
}

/**
 * Comprime una foto de la cámara o la galería en el dispositivo.
 * Respeta la orientación EXIF y elimina los metadatos (incluida la ubicación).
 */
export async function compressPhoto(file: Blob): Promise<{ blob: Blob; thumb: Blob }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const [blob, thumb] = await Promise.all([
      encode(bitmap, PHOTO_MAX, 0.8),
      encode(bitmap, THUMB_MAX, 0.7),
    ]);
    return { blob, thumb };
  } finally {
    bitmap.close();
  }
}
