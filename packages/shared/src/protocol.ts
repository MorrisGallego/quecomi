/**
 * Protocolo HTTP entre la app y el servidor de sincronización (`/api`).
 *
 * El servidor es zero-knowledge: solo ve identificadores opacos, sobres cifrados,
 * la sal y los parámetros de Argon2id, las DEK envueltas y hashes de las
 * credenciales derivadas. Nunca la contraseña, la clave de recuperación ni datos en claro.
 */

export interface KdfParamsWire {
  alg: 'argon2id';
  m: number;
  t: number;
  p: number;
}

export interface KeyBundleWire {
  kdf: KdfParamsWire;
  salt: string;
  wrappedDek: string;
  wrappedDekRecovery: string;
}

export interface PreloginRequest {
  username: string;
}
export interface PreloginResponse {
  kdf: KdfParamsWire;
  salt: string;
}

export interface RegisterRequest {
  username: string;
  authKey: string;
  recoveryAuthKey: string;
  bundle: KeyBundleWire;
}

export interface LoginRequest {
  username: string;
  authKey: string;
}

export interface SessionResponse {
  token: string;
  bundle: KeyBundleWire;
}

export interface ChangePasswordRequest {
  authKey: string;
  newAuthKey: string;
  kdf: KdfParamsWire;
  salt: string;
  wrappedDek: string;
}

export interface RecoveryBundleRequest {
  username: string;
  recoveryAuthKey: string;
}

export interface RecoverRequest extends RecoveryBundleRequest {
  newAuthKey: string;
  kdf: KdfParamsWire;
  salt: string;
  wrappedDek: string;
}

export interface DeleteAccountRequest {
  authKey: string;
}

export interface SyncRecordWire {
  /** Identificador opaco (HMAC del identificador local). */
  id: string;
  /** Revisión asignada por el servidor, creciente por cuenta. */
  rev: number;
  /** Sobre cifrado en base64url. */
  data: string;
}

export interface PullResponse {
  records: SyncRecordWire[];
  /** Última revisión incluida (o la actual si no hay cambios). */
  rev: number;
  more: boolean;
}

export interface PushRequest {
  records: { id: string; data: string }[];
}
export interface PushResponse {
  rev: number;
}

export interface ApiError {
  error: string;
}

export const LIMITS = {
  /** Tamaño máximo de un registro cifrado (base64url). */
  maxRecordChars: 96 * 1024,
  maxPushRecords: 200,
  maxPullRecords: 500,
  /** Tamaño máximo de una foto cifrada. */
  maxBlobBytes: 4 * 1024 * 1024,
} as const;

export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
export const OPAQUE_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

export function normalizeUsername(u: string): string {
  return u.trim().toLowerCase();
}

// ─── Notificaciones push ─────────────────────────────────────────────────────
//
// Los avisos no van ligados a la cuenta: cada dispositivo se registra aparte con
// un secreto propio. El servidor solo conoce la suscripción del navegador, la zona
// horaria y las horas de aviso, con claves aleatorias que no revelan qué comida es.

export interface PushSubscriptionWire {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushScheduleItem {
  /** Clave aleatoria del aviso (el dispositivo sabe a qué comida corresponde). */
  key: string;
  /** Hora local HH:mm. */
  time: string;
}

export interface PushRegisterRequest {
  subscription: PushSubscriptionWire;
  timezone: string;
  items: PushScheduleItem[];
}

export interface PushRegisterResponse {
  deviceId: string;
  secret: string;
}

export type PushUpdateRequest = PushRegisterRequest;

export interface PushSkipRequest {
  key: string;
  /** Fecha local en la que ya no hace falta avisar. */
  date: string;
}

/** Contenido (cifrado de extremo a extremo por Web Push) de cada aviso. */
export interface PushPayload {
  key: string;
  date: string;
  test?: boolean;
}

export const PUSH_LIMITS = { maxItems: 12, keyRe: /^[A-Za-z0-9_-]{8,32}$/ } as const;

// ─── Enlaces para compartir ──────────────────────────────────────────────────
//
// Una copia de solo lectura del historial (p. ej. para la nutricionista), cifrada
// en el dispositivo con una clave aleatoria que solo viaja en el fragmento (#) del
// enlace: el servidor guarda bytes opacos y los borra al caducar. Tampoco van
// ligados a la cuenta: quien lo crea recibe un secreto para revocarlo.

export interface ShareCreateResponse {
  id: string;
  secret: string;
  /** Milisegundos desde epoch. */
  expiresAt: number;
}

export const SHARE_LIMITS = {
  /** Tamaño máximo de una copia cifrada (con fotos). */
  maxBytes: 48 * 1024 * 1024,
  /** Duraciones permitidas, en días. */
  expiryDays: [1, 7, 30],
} as const;
