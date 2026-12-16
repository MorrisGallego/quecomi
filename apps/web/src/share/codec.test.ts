import { describe, expect, it } from 'vitest';
import type { Report } from '../lib/report';
import { decodeShare, encodeShare, ShareFormatError, shareUrl } from './codec';

const report: Report = {
  from: '2026-12-01',
  to: '2026-12-01',
  options: { photos: true, exercise: true, wellbeing: true, notes: true },
  days: [
    {
      date: '2026-12-01',
      meals: [
        {
          slotId: 's1',
          slotName: 'Desayuno',
          time: '08:00',
          logged: true,
          description: 'Avena con plátano',
          photoId: 'p1',
        },
      ],
      done: 1,
      total: 1,
      notes: 'Bien',
    },
  ],
  totals: { meals: 1, expected: 1, photos: 1, ateOut: 0, completeDays: 1, activeDays: 0 },
};

const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

describe('copia para compartir', () => {
  it('cifra el informe y las fotos y los recupera con la clave', async () => {
    const photo = new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'image/webp' });
    const other = new Blob([new Uint8Array([9, 9])], { type: 'image/jpeg' });
    const { bytes, key } = await encodeShare(
      report,
      new Map([
        ['p1', photo],
        ['p2', other],
      ]),
      1234,
    );
    // El texto no aparece en claro.
    expect(new TextDecoder().decode(bytes)).not.toContain('Avena');
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const copy = await decodeShare(bytes, key);
    expect(copy.createdAt).toBe(1234);
    expect(copy.report).toEqual(report);
    expect(copy.photos.get('p1')?.type).toBe('image/webp');
    expect(await bytesOf(copy.photos.get('p1') as Blob)).toEqual(new Uint8Array([1, 2, 3, 250]));
    expect(await bytesOf(copy.photos.get('p2') as Blob)).toEqual(new Uint8Array([9, 9]));
  });

  it('con otra clave, una clave mal copiada o datos alterados, falla sin revelar nada', async () => {
    const { bytes, key } = await encodeShare(report, new Map());
    const other = await encodeShare(report, new Map());
    await expect(decodeShare(bytes, other.key)).rejects.toBeInstanceOf(ShareFormatError);
    await expect(decodeShare(bytes, key.slice(0, 20))).rejects.toBeInstanceOf(ShareFormatError);
    const tampered = bytes.slice();
    tampered[tampered.length - 1] = (tampered.at(-1) ?? 0) ^ 1;
    await expect(decodeShare(tampered, key)).rejects.toBeInstanceOf(ShareFormatError);
  });

  it('la clave va en el fragmento del enlace', () => {
    expect(shareUrl('abc', 'k3y', 'https://x.example')).toBe(
      'https://x.example/compartido/abc#k3y',
    );
  });
});
