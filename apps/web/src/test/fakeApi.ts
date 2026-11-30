import type { KeyBundleWire, SessionResponse } from '@diet/shared';
import { type Api, ApiError } from '../sync/api';

interface User {
  username: string;
  authKey: string;
  recoveryAuthKey: string;
  bundle: KeyBundleWire;
  rev: number;
  records: Map<string, { rev: number; data: string }>;
  blobs: Map<string, Uint8Array>;
}

/**
 * Servidor en memoria con la misma semántica que `apps/server` (revisiones por
 * cuenta, upsert por id opaco, blobs), para probar el cliente sin red.
 * Sus tests propios están en apps/server; aquí se comprueba el cliente.
 */
export function fakeApi() {
  const users = new Map<string, User>();
  const sessions = new Map<string, string>();
  let n = 0;
  const session = (u: User): SessionResponse => {
    const token = `t${++n}`;
    sessions.set(token, u.username);
    return { token, bundle: u.bundle };
  };
  const auth = (token: string) => {
    const name = sessions.get(token);
    const u = name ? users.get(name) : undefined;
    if (!u) throw new ApiError(401, 'Sesión no válida');
    return u;
  };

  const api: Api & { users: typeof users; offline: boolean } = {
    users,
    offline: false,
    async prelogin(username) {
      const u = users.get(username);
      return u
        ? { kdf: u.bundle.kdf, salt: u.bundle.salt }
        : { kdf: { alg: 'argon2id', m: 65536, t: 3, p: 1 }, salt: 'AAAAAAAAAAAAAAAAAAAAAA' };
    },
    async register(req) {
      if (users.has(req.username)) throw new ApiError(409, 'Ese nombre de usuario ya existe');
      const u: User = {
        username: req.username,
        authKey: req.authKey,
        recoveryAuthKey: req.recoveryAuthKey,
        bundle: req.bundle,
        rev: 0,
        records: new Map(),
        blobs: new Map(),
      };
      users.set(u.username, u);
      return session(u);
    },
    async login(req) {
      const u = users.get(req.username);
      if (!u || u.authKey !== req.authKey)
        throw new ApiError(401, 'Usuario o contraseña incorrectos');
      return session(u);
    },
    async logout(token) {
      sessions.delete(token);
    },
    async changePassword(token, req) {
      const u = auth(token);
      if (u.authKey !== req.authKey) throw new ApiError(403, 'La contraseña actual no es correcta');
      u.authKey = req.newAuthKey;
      u.bundle = { ...u.bundle, kdf: req.kdf, salt: req.salt, wrappedDek: req.wrappedDek };
      return { bundle: u.bundle };
    },
    async recoveryBundle(req) {
      const u = users.get(req.username);
      if (!u || u.recoveryAuthKey !== req.recoveryAuthKey) throw new ApiError(401, 'Incorrecto');
      return { bundle: u.bundle };
    },
    async recover(req) {
      const u = users.get(req.username);
      if (!u || u.recoveryAuthKey !== req.recoveryAuthKey) throw new ApiError(401, 'Incorrecto');
      u.authKey = req.newAuthKey;
      u.bundle = { ...u.bundle, kdf: req.kdf, salt: req.salt, wrappedDek: req.wrappedDek };
      return session(u);
    },
    async deleteAccount(token, authKey) {
      const u = auth(token);
      if (u.authKey !== authKey) throw new ApiError(403, 'La contraseña no es correcta');
      users.delete(u.username);
    },
    async pull(token, since) {
      const u = auth(token);
      const records = [...u.records.entries()]
        .filter(([, r]) => r.rev > since)
        .sort((a, b) => a[1].rev - b[1].rev)
        .map(([id, r]) => ({ id, ...r }));
      const page = records.slice(0, 3); // páginas pequeñas para probar la paginación
      const more = records.length > 3;
      return { records: page, rev: more ? (page.at(-1)?.rev ?? since) : u.rev, more };
    },
    async push(token, req) {
      const u = auth(token);
      for (const r of req.records) u.records.set(r.id, { rev: ++u.rev, data: r.data });
      return { rev: u.rev };
    },
    async putBlob(token, id, bytes) {
      auth(token).blobs.set(id, bytes);
    },
    async getBlob(token, id) {
      return auth(token).blobs.get(id) ?? null;
    },
    async deleteBlob(token, id) {
      auth(token).blobs.delete(id);
    },
  };
  return api;
}
