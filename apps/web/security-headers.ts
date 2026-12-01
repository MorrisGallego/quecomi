/**
 * Cabeceras de seguridad de la app. Las mismas deben estar en deploy/Caddyfile
 * (un test lo comprueba). Aquí se usan para `vite preview`.
 *
 * - script-src: solo código propio; 'wasm-unsafe-eval' permite compilar el
 *   WebAssembly de Argon2id (sin permitir eval de JavaScript).
 * - style-src 'unsafe-inline': React usa atributos style (p. ej. el calendario).
 * - img-src blob: para las fotos guardadas en el dispositivo.
 * - connect-src 'self': la app solo habla con su propio servidor.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), microphone=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
