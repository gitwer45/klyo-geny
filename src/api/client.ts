let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  code: string;
  requestId?: string | null;
  data?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code = 'unknown_error',
    requestId?: string | null,
    data?: Record<string, unknown>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.data = data;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) {
      throw new ApiError('Erreur serveur inattendue.', res.status);
    }
    return (await res.text()) as unknown as T;
  }

  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      String(json.error || 'Une erreur est survenue.'),
      res.status,
      String(json.code || 'api_error'),
      json.request_id ? String(json.request_id) : null,
      json
    );
  }

  return json as T;
}

export async function downloadCsv(path: string, filename: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const res = await fetch(path, { headers });
  if (!res.ok) {
    throw new ApiError('Impossible d’exporter le fichier CSV.', res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
