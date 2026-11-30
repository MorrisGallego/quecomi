import type {
  ChangePasswordRequest,
  KeyBundleWire,
  LoginRequest,
  PreloginResponse,
  PullResponse,
  PushRequest,
  PushResponse,
  RecoverRequest,
  RecoveryBundleRequest,
  RegisterRequest,
  SessionResponse,
} from '@diet/shared';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Sin conexión o servidor inaccesible. */
export class NetworkError extends Error {
  constructor() {
    super('Sin conexión con el servidor');
    this.name = 'NetworkError';
  }
}

export interface Api {
  prelogin(username: string): Promise<PreloginResponse>;
  register(req: RegisterRequest): Promise<SessionResponse>;
  login(req: LoginRequest): Promise<SessionResponse>;
  logout(token: string): Promise<void>;
  changePassword(token: string, req: ChangePasswordRequest): Promise<{ bundle: KeyBundleWire }>;
  recoveryBundle(req: RecoveryBundleRequest): Promise<{ bundle: KeyBundleWire }>;
  recover(req: RecoverRequest): Promise<SessionResponse>;
  deleteAccount(token: string, authKey: string): Promise<void>;
  pull(token: string, since: number): Promise<PullResponse>;
  push(token: string, req: PushRequest): Promise<PushResponse>;
  putBlob(token: string, id: string, bytes: Uint8Array): Promise<void>;
  /** `null` si no existe. */
  getBlob(token: string, id: string): Promise<Uint8Array | null>;
  deleteBlob(token: string, id: string): Promise<void>;
}

/** Cliente HTTP de la API (`/api` en el mismo origen; en desarrollo lo redirige el proxy de Vite). */
export function httpApi(base = '/api'): Api {
  const call = async (
    method: string,
    path: string,
    { token, json, bytes }: { token?: string; json?: unknown; bytes?: Uint8Array } = {},
  ): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let body: BodyInit | undefined;
    if (json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(json);
    } else if (bytes) {
      headers['Content-Type'] = 'application/octet-stream';
      body = bytes as Uint8Array<ArrayBuffer>;
    }
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, { method, headers, body, cache: 'no-store' });
    } catch {
      throw new NetworkError();
    }
    if (!res.ok && res.status !== 404) {
      let message = `Error ${res.status}`;
      try {
        message = ((await res.json()) as { error?: string }).error ?? message;
      } catch {
        // respuesta sin JSON (p. ej. proxy caído)
      }
      if (res.status === 502 || res.status === 503 || res.status === 504) throw new NetworkError();
      throw new ApiError(res.status, message);
    }
    return res;
  };
  const json = async <T>(p: Promise<Response>): Promise<T> => {
    const res = await p;
    if (res.status === 404) throw new ApiError(404, 'No encontrado');
    return (await res.json()) as T;
  };

  return {
    prelogin: (username) => json(call('POST', '/auth/prelogin', { json: { username } })),
    register: (req) => json(call('POST', '/auth/register', { json: req })),
    login: (req) => json(call('POST', '/auth/login', { json: req })),
    logout: async (token) => {
      await call('POST', '/auth/logout', { token });
    },
    changePassword: (token, req) =>
      json(call('POST', '/auth/change-password', { token, json: req })),
    recoveryBundle: (req) => json(call('POST', '/auth/recovery-bundle', { json: req })),
    recover: (req) => json(call('POST', '/auth/recover', { json: req })),
    deleteAccount: async (token, authKey) => {
      await call('POST', '/account/delete', { token, json: { authKey } });
    },
    pull: (token, since) => json(call('GET', `/sync?since=${since}`, { token })),
    push: (token, req) => json(call('POST', '/sync', { token, json: req })),
    putBlob: async (token, id, bytes) => {
      await call('PUT', `/blobs/${id}`, { token, bytes });
    },
    getBlob: async (token, id) => {
      const res = await call('GET', `/blobs/${id}`, { token });
      if (res.status === 404) return null;
      return new Uint8Array(await res.arrayBuffer());
    },
    deleteBlob: async (token, id) => {
      await call('DELETE', `/blobs/${id}`, { token });
    },
  };
}
