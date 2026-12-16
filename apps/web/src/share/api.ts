import type { ShareCreateResponse } from '@diet/shared';

export class ShareApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ShareApiError';
  }
}

const errorOf = async (res: Response, fallback: string) => {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return new ShareApiError(res.status, body?.error ?? fallback);
};

const request = async (input: string, init?: RequestInit) => {
  try {
    return await fetch(input, init);
  } catch {
    throw new ShareApiError(0, 'Sin conexión con el servidor.');
  }
};

export async function createShare(
  bytes: Uint8Array,
  days: number,
  base = '/api',
): Promise<ShareCreateResponse> {
  const res = await request(`${base}/shares?days=${days}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: bytes as Uint8Array<ArrayBuffer>,
  });
  if (res.status === 413) {
    throw new ShareApiError(413, 'Ocupa demasiado. Prueba sin fotos o con menos días.');
  }
  if (!res.ok) throw await errorOf(res, 'No se pudo crear el enlace.');
  return (await res.json()) as ShareCreateResponse;
}

export async function fetchShare(
  id: string,
  base = '/api',
): Promise<{ bytes: Uint8Array; expiresAt: number }> {
  const res = await request(`${base}/shares/${encodeURIComponent(id)}`);
  if (!res.ok) throw await errorOf(res, 'No se pudo abrir el enlace.');
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    expiresAt: Number(res.headers.get('X-Share-Expires-At')) || 0,
  };
}

export async function revokeShare(id: string, secret: string, base = '/api'): Promise<void> {
  const res = await request(`${base}/shares/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'X-Share-Secret': secret },
  });
  if (!res.ok) throw await errorOf(res, 'No se pudo revocar el enlace.');
}
