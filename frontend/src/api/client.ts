const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

let csrfToken: string | null = null;

async function getCsrf(force = false): Promise<string> {
  if (!csrfToken || force) {
    const res = await fetch(`${BASE}/auth/csrf`, { credentials: 'include' });
    csrfToken = ((await res.json()) as { csrfToken: string }).csrfToken;
  }
  return csrfToken;
}

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  form?: FormData;
}

export async function api<T = unknown>(path: string, opts: Options = {}, retried = false): Promise<T> {
  const method = opts.method ?? (opts.body || opts.form ? 'POST' : 'GET');
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['x-csrf-token'] = await getCsrf();
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    credentials: 'include',
    body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (data?.code === 'CSRF_FAILED' && !retried) {
      await getCsrf(true);
      return api<T>(path, opts, true);
    }
    throw new ApiError(res.status, data?.code ?? 'ERROR', data?.message ?? `Request failed (${res.status})`, data?.details);
  }
  return data as T;
}

export const downloadUrl = (documentId: string) => `${BASE}/documents/${documentId}/download`;

export function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    const details = Array.isArray(err.details)
      ? (err.details as { path?: string; message?: string }[])
          .map((d) => (d.path ? `${d.path}: ${d.message}` : d.message))
          .filter(Boolean)
          .join('; ')
      : err.details && typeof err.details === 'object'
        ? Object.values(err.details as Record<string, unknown>).flat().join(', ')
        : '';
    return details ? `${err.message} — ${details}` : err.message;
  }
  return err instanceof Error ? err.message : 'Something went wrong';
}
