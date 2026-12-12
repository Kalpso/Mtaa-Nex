export interface ApiErrorPayload {
  code: string;
  message: string;
  referenceId?: string;
  details?: unknown;
}

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly referenceId?: string;
  public readonly details?: unknown;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message);
    this.status = status;
    this.code = payload.code;
    this.referenceId = payload.referenceId;
    this.details = payload.details;
  }
}

let inMemoryToken: string | null = null;
let inMemoryActiveOrgId: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setActiveOrganisationId(orgId: string | null): void {
  inMemoryActiveOrgId = orgId;
}

export function getActiveOrganisationId(): string | null {
  return inMemoryActiveOrgId;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    orgId?: string | null;
    idempotencyKey?: string;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  const effectiveOrg = options.orgId !== undefined ? options.orgId : inMemoryActiveOrgId;
  if (effectiveOrg) {
    headers['X-Organisation-Id'] = effectiveOrg;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiClientError(0, {
      code: 'NETWORK_ERROR',
      message: 'Network request failed. Check your connection and retry.',
    });
  }

  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  }

  if (!response.ok) {
    const errObj = (parsed.error as ApiErrorPayload | undefined) ?? {
      code: 'HTTP_ERROR',
      message: `Request failed with status ${response.status}`,
    };
    throw new ApiClientError(response.status, errObj);
  }

  return parsed as T;
}

export async function downloadPrivateFile(path: string, filename: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  const response = await fetch(path, { headers });
  if (!response.ok) {
    throw new ApiClientError(response.status, {
      code: 'DOWNLOAD_FAILED',
      message: 'Unable to download private document.',
    });
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
