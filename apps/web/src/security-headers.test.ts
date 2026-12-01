// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CSP, SECURITY_HEADERS } from '../security-headers';

// Vitest se ejecuta desde apps/web.
const caddyfile = readFileSync(resolve(process.cwd(), '../../deploy/Caddyfile'), 'utf8');

/** Valor de una cabecera dentro del bloque `header { … }` del Caddyfile. */
function caddyHeader(name: string): string | undefined {
  const m = new RegExp(`^\\s*${name}\\s+"([^"]*)"`, 'm').exec(caddyfile);
  return m?.[1];
}

describe('cabeceras de seguridad', () => {
  it('el Caddyfile de producción usa las mismas cabeceras que la vista previa', () => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(caddyHeader(name), name).toBe(value);
    }
  });

  it('la CSP no permite eval de JavaScript ni orígenes externos', () => {
    expect(CSP).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(CSP).not.toContain("'unsafe-eval'");
    expect(CSP).not.toMatch(/https?:\/\//);
    expect(CSP).toContain("frame-ancestors 'none'");
    expect(CSP).toContain("connect-src 'self'");
  });
});
