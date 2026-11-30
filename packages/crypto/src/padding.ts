/**
 * Padmé (Nikitin et al., "Reducing Metadata Leakage from Encrypted Files and
 * Communication with PURBs", 2019): redondea una longitud de forma que solo se
 * filtran O(log log L) bits de información, con un sobrecoste máximo del ~12 %.
 */
export function padme(length: number): number {
  if (!Number.isInteger(length) || length < 0) throw new RangeError('Longitud no válida');
  if (length < 2) return length;
  const e = Math.floor(Math.log2(length));
  const s = Math.floor(Math.log2(e)) + 1;
  const step = 2 ** (e - s);
  return Math.ceil(length / step) * step;
}

/** Tamaño mínimo de un registro relleno: oculta la longitud de los textos cortos. */
export const MIN_PADDED = 256;
const HEADER = 4;

/** Antepone la longitud (uint32 BE) y rellena con ceros hasta el tamaño Padmé. */
export function pad(data: Uint8Array, min = MIN_PADDED): Uint8Array {
  if (data.length > 0xffffffff - HEADER) throw new RangeError('Datos demasiado grandes');
  const size = padme(Math.max(min, HEADER + data.length));
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, data.length);
  out.set(data, HEADER);
  return out;
}

export function unpad(padded: Uint8Array): Uint8Array {
  if (padded.length < HEADER) throw new RangeError('Relleno no válido');
  const len = new DataView(padded.buffer, padded.byteOffset, padded.byteLength).getUint32(0);
  if (len > padded.length - HEADER) throw new RangeError('Relleno no válido');
  return padded.slice(HEADER, HEADER + len);
}
