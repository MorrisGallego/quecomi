import { describe, expect, test } from 'bun:test';
import { argon2Sync } from 'node:crypto';
import {
  concatBytes,
  fromBase64Url,
  fromUtf8,
  randomBytes,
  toBase64Url,
  utf8,
  wipe,
} from './encoding';
import { open, openBlob, openRecord, seal, sealBlob, sealRecord } from './envelope';
import { DecryptError, InvalidRecoveryKeyError } from './errors';
import {
  deriveMasterKey,
  hkdfAesKey,
  hkdfBytes,
  INFO,
  normalizePassword,
  validateKdf,
} from './kdf';
import { pad, padme, unpad } from './padding';
import { formatRecoveryKey, parseRecoveryKey } from './recovery';

const WEAK = { alg: 'argon2id' as const, m: 1024, t: 2, p: 1 };
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

async function aesKey() {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

describe('encoding', () => {
  test('base64url ida y vuelta, sin relleno y con todos los bytes', () => {
    for (const n of [0, 1, 2, 3, 31, 32, 100_000]) {
      const b = randomBytes(n);
      const s = toBase64Url(b);
      expect(s).toMatch(/^[A-Za-z0-9_-]*$/);
      expect(fromBase64Url(s)).toEqual(b);
    }
    expect(toBase64Url(new Uint8Array([0xfb, 0xff]))).toBe('-_8');
  });

  test('base64url rechaza entradas no válidas', () => {
    expect(() => fromBase64Url('a+b/')).toThrow();
    expect(() => fromBase64Url('abcde')).toThrow();
  });

  test('utf8, concat y wipe', () => {
    expect(fromUtf8(utf8('Señor ñandú 🥑'))).toBe('Señor ñandú 🥑');
    expect(() => fromUtf8(new Uint8Array([0xff]))).toThrow();
    expect(concatBytes(new Uint8Array([1]), new Uint8Array([2, 3]))).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    const s = new Uint8Array([1, 2, 3]);
    wipe(s);
    expect(s).toEqual(new Uint8Array(3));
  });
});

describe('padding', () => {
  test('padme nunca reduce, es monótona y su sobrecoste es ≤ 12 %', () => {
    let prev = 0;
    for (let n = 0; n < 70_000; n += 7) {
      const p = padme(n);
      expect(p).toBeGreaterThanOrEqual(n);
      expect(p).toBeGreaterThanOrEqual(prev);
      if (n > 0) expect((p - n) / n).toBeLessThanOrEqual(0.12);
      prev = p;
    }
    expect(padme(0)).toBe(0);
    expect(padme(1)).toBe(1);
    expect(() => padme(-1)).toThrow();
    expect(() => padme(1.5)).toThrow();
  });

  test('pad/unpad conserva los datos y agrupa tamaños', () => {
    const a = pad(utf8('Café'));
    const b = pad(utf8('Lentejas con verduras y una manzana'));
    expect(a.length).toBe(256);
    expect(b.length).toBe(256);
    expect(fromUtf8(unpad(a))).toBe('Café');
    expect(unpad(pad(new Uint8Array(0)))).toEqual(new Uint8Array(0));
    expect(pad(randomBytes(5000)).length).toBe(padme(5004));
  });

  test('unpad rechaza longitudes imposibles', () => {
    const p = pad(utf8('x'));
    new DataView(p.buffer).setUint32(0, 9999);
    expect(() => unpad(p)).toThrow();
    expect(() => unpad(new Uint8Array(2))).toThrow();
  });
});

describe('sobre AES-GCM', () => {
  test('ida y vuelta, IV distinto cada vez', async () => {
    const key = await aesKey();
    const msg = utf8('hola');
    const a = await seal(key, msg, 'ctx');
    const b = await seal(key, msg, 'ctx');
    expect(hex(a)).not.toBe(hex(b));
    expect(a[0]).toBe(1);
    expect(a.length).toBe(1 + 12 + msg.length + 16);
    expect(await open(key, a, 'ctx')).toEqual(msg);
  });

  test('falla con otra clave, otro contexto o un bit alterado', async () => {
    const key = await aesKey();
    const env = await seal(key, utf8('secreto'), 'ctx');
    await expect(open(await aesKey(), env, 'ctx')).rejects.toBeInstanceOf(DecryptError);
    await expect(open(key, env, 'otro')).rejects.toBeInstanceOf(DecryptError);
    for (const i of [0, 5, 20, env.length - 1]) {
      const t = env.slice();
      t[i] = (t[i] ?? 0) ^ 1;
      await expect(open(key, t, 'ctx')).rejects.toBeInstanceOf(DecryptError);
    }
    await expect(open(key, env.slice(0, 20), 'ctx')).rejects.toBeInstanceOf(DecryptError);
  });

  test('registros: el sobre está atado a su id y oculta la longitud', async () => {
    const dek = await aesKey();
    const value = { type: 'entry', data: { description: 'Avena con fruta', date: '2026-11-30' } };
    const env = await sealRecord(dek, 'id-1', value);
    expect(await openRecord(dek, 'id-1', env)).toEqual(value);
    await expect(openRecord(dek, 'id-2', env)).rejects.toBeInstanceOf(DecryptError);
    const short = await sealRecord(dek, 'id-3', { d: 'a' });
    expect(short.length).toBe(env.length);
    // Ni el tipo ni el texto aparecen en claro.
    const raw = new TextDecoder('latin1').decode(env);
    expect(raw).not.toContain('Avena');
    expect(raw).not.toContain('entry');
  });

  test('registros: contenido no JSON tras descifrar se rechaza', async () => {
    const dek = await aesKey();
    const env = await seal(dek, pad(utf8('{no json')), 'diet-tracker/record/v1|x');
    await expect(openRecord(dek, 'x', env)).rejects.toBeInstanceOf(DecryptError);
  });

  test('fotos: ida y vuelta, atadas a id y variante, con tamaño redondeado', async () => {
    const dek = await aesKey();
    const photo = randomBytes(150_000);
    const env = await sealBlob(dek, 'p1', 'full', photo);
    expect(await openBlob(dek, 'p1', 'full', env)).toEqual(photo);
    await expect(openBlob(dek, 'p1', 'thumb', env)).rejects.toBeInstanceOf(DecryptError);
    await expect(openBlob(dek, 'p2', 'full', env)).rejects.toBeInstanceOf(DecryptError);
    expect(env.length - 29).toBe(padme(150_004));
    const bad = await seal(dek, new Uint8Array([0, 0]), 'diet-tracker/blob/v1|p3|full');
    await expect(openBlob(dek, 'p3', 'full', bad)).rejects.toBeInstanceOf(DecryptError);
  });
});

describe('Argon2id y HKDF', () => {
  test('coincide con la implementación nativa de Bun/Node (vector cruzado)', async () => {
    const salt = utf8('somesaltsomesalt');
    const ours = await deriveMasterKey('password', salt, WEAK, { allowWeak: true });
    const native = argon2Sync('argon2id', {
      message: 'password',
      nonce: Buffer.from(salt),
      parallelism: 1,
      tagLength: 32,
      memory: 1024,
      passes: 2,
    });
    expect(hex(ours)).toBe(Buffer.from(native).toString('hex'));
    expect(hex(ours)).toBe('08a19ee7f6d7f589c2ab6af18d6e724172b19f7d6fd462b38430ab31ceabeaf0');
  });

  test('normaliza la contraseña (NFC/NFKC) para teclados distintos', async () => {
    const salt = randomBytes(16);
    const composed = 'año';
    const decomposed = 'año';
    expect(normalizePassword(decomposed)).toBe(composed);
    expect(hex(await deriveMasterKey(composed, salt, WEAK, { allowWeak: true }))).toBe(
      hex(await deriveMasterKey(decomposed, salt, WEAK, { allowWeak: true })),
    );
  });

  test('valida parámetros y sal', async () => {
    expect(() => validateKdf(WEAK)).toThrow();
    expect(() => validateKdf(WEAK, { allowWeak: true })).not.toThrow();
    expect(() => validateKdf({ ...WEAK, m: 4 * 1024 * 1024 }, { allowWeak: true })).toThrow();
    expect(() => validateKdf({ ...WEAK, t: 0 }, { allowWeak: true })).toThrow();
    expect(() => validateKdf({ ...WEAK, p: 9 }, { allowWeak: true })).toThrow();
    expect(() =>
      validateKdf({ ...WEAK, alg: 'scrypt' } as unknown as typeof WEAK, { allowWeak: true }),
    ).toThrow();
    await expect(deriveMasterKey('x', randomBytes(8), WEAK, { allowWeak: true })).rejects.toThrow(
      'Sal',
    );
  });

  test('HKDF da subclaves distintas e independientes', async () => {
    const ikm = randomBytes(32);
    const auth = await hkdfBytes(ikm, INFO.auth);
    const recAuth = await hkdfBytes(ikm, INFO.recoveryAuth);
    expect(auth.length).toBe(32);
    expect(hex(auth)).not.toBe(hex(recAuth));
    expect(hex(auth)).not.toBe(hex(ikm));
    // La KEK no se puede exportar.
    const kek = await hkdfAesKey(ikm, INFO.kek);
    expect(kek.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', kek)).rejects.toThrow();
  });

  test('HKDF-SHA256 coincide con RFC 5869 (caso 3, sal e info vacías)', async () => {
    const ikm = new Uint8Array(22).fill(0x0b);
    const okm = await hkdfBytes(ikm, '', 42);
    expect(hex(okm)).toBe(
      '8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8',
    );
  });
});

describe('clave de recuperación', () => {
  test('formato legible y tolerante al leerla', async () => {
    const secret = randomBytes(32);
    const key = await formatRecoveryKey(secret);
    expect(key).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){10}[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(await parseRecoveryKey(key)).toEqual(secret);
    const sloppy = key.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l');
    expect(await parseRecoveryKey(sloppy)).toEqual(secret);
  });

  test('detecta erratas, longitudes y caracteres inválidos', async () => {
    const key = await formatRecoveryKey(randomBytes(32));
    const c = key[0] === 'A' ? 'B' : 'A';
    await expect(parseRecoveryKey(c + key.slice(1))).rejects.toBeInstanceOf(
      InvalidRecoveryKeyError,
    );
    await expect(parseRecoveryKey(key.slice(0, -1))).rejects.toThrow('caracteres');
    await expect(parseRecoveryKey(`${key.slice(0, -1)}U`)).rejects.toThrow('no válidos');
    await expect(formatRecoveryKey(randomBytes(16))).rejects.toThrow();
  });
});
