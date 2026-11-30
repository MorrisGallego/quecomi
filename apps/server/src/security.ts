import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Las credenciales que envía el cliente (authKey, recoveryAuthKey) ya son claves
 * de 256 bits derivadas con Argon2id en el dispositivo, así que un SHA-256 basta
 * para guardarlas: un atacante con la BD tendría que repetir Argon2id por cada
 * contraseña candidata igualmente. Así el login es barato y no da pie a DoS.
 */
export function sha256(data: string | Uint8Array): Buffer {
  return createHash('sha256').update(data).digest();
}

export function safeEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

export function randomToken(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
}

/** Sal señuelo determinista para usuarios inexistentes (evita enumerar cuentas). */
export function decoySalt(secret: Uint8Array, username: string): string {
  return createHmac('sha256', secret)
    .update(`prelogin|${username}`)
    .digest()
    .subarray(0, 16)
    .toString('base64url');
}

/** Limitador en memoria por clave (ventana fija). Suficiente para una sola instancia. */
export class RateLimiter {
  private hits = new Map<string, { count: number; reset: number }>();

  constructor(
    private max: number,
    private windowMs: number,
    private now: () => number = Date.now,
  ) {}

  /** Devuelve los segundos de espera si se supera el límite, o 0 si se permite. */
  hit(key: string): number {
    const t = this.now();
    const cur = this.hits.get(key);
    if (!cur || cur.reset <= t) {
      this.hits.set(key, { count: 1, reset: t + this.windowMs });
      if (this.hits.size > 10_000) this.prune(t);
      return 0;
    }
    cur.count++;
    return cur.count > this.max ? Math.ceil((cur.reset - t) / 1000) : 0;
  }

  private prune(t: number) {
    for (const [k, v] of this.hits) if (v.reset <= t) this.hits.delete(k);
  }
}
