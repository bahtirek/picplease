/**
 * fetch wrappers for the helper and requester calls (docs/web/api-usage.md, docs/web/plan.md). The token always travels in the
 * Authorization header, never in a URL. Nothing here logs.
 */

export const SERVER_ERROR_CODES = [
  'NOT_FOUND',
  'UNAUTHORIZED',
  'ALREADY_CLAIMED',
  'SESSION_FINISHED',
  'SESSION_GONE',
  'UPLOAD_LIMIT_REACHED',
  'RATE_LIMITED',
  'INVALID_REQUEST',
  'INTERNAL_ERROR',
] as const;

export type ServerErrorCode = (typeof SERVER_ERROR_CODES)[number];
/** NETWORK: no answer (offline, timeout, CORS refusal). */
export type ApiErrorCode = ServerErrorCode | 'NETWORK';

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    readonly code: ApiErrorCode,
    readonly status: number | null,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export interface Limits {
  maxInFlight: number;
  maxPhotoBytes: number;
  uploadUrlTtlSeconds: number;
}

/** Used only when the claim response leaves a limit out (docs/web/overview.md). */
export const DEFAULT_LIMITS: Limits = {
  maxInFlight: 5,
  maxPhotoBytes: 5 * 1024 * 1024,
  uploadUrlTtlSeconds: 600,
};

export interface ClaimResult {
  sessionId: string;
  helperToken: string;
  limits: Limits;
}

export interface UploadTarget {
  photoId: string;
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export type SessionState =
  'pending' | 'claimed' | 'finished' | 'stopped' | 'revoked' | 'expired' | 'closed';

export interface SessionStatus {
  sessionId: string;
  state: SessionState;
}

/** `POST /sessions`. `requesterToken` is a secret: sessionStorage only, never logged. */
export interface CreatedSession {
  sessionId: string;
  qrPngBase64: string;
  requesterToken: string;
  expiresAt: string;
}

export interface PendingPhoto {
  photoId: string;
  uploadedAt: string;
}

/** `GET /sessions/:id/photos`: confirmed photos not acknowledged yet, oldest first. */
export interface PendingPhotos {
  state: SessionState;
  photos: PendingPhoto[];
  /** Photos the helper is still uploading (URL issued, not confirmed); 0 when left out. */
  uploading: number;
}

/** `GET /photos/:id/download`: a signed GET URL. */
export interface DownloadTarget {
  photoId: string;
  url: string;
  expiresAt: string;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface ApiClientOptions {
  baseUrl: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

export const SESSION_STATES: readonly SessionState[] = [
  'pending',
  'claimed',
  'finished',
  'stopped',
  'revoked',
  'expired',
  'closed',
];

/** The body's code wins; the HTTP status is the fallback. */
export function errorFromResponse(status: number, body: unknown): ApiError {
  if (isRecord(body) && typeof body.code === 'string') {
    const code = SERVER_ERROR_CODES.find((c) => c === body.code);
    if (code) {
      return new ApiError(code, status, typeof body.message === 'string' ? body.message : code);
    }
  }
  return new ApiError(codeForStatus(status), status);
}

function codeForStatus(status: number): ServerErrorCode {
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 404) return 'NOT_FOUND';
  if (status === 410) return 'SESSION_GONE';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'INTERNAL_ERROR';
  return 'INVALID_REQUEST';
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly fetchFn: FetchLike;
  private readonly timeoutMs: number;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl;
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async claim(sessionId: string, secret: string): Promise<ClaimResult> {
    const body = await this.request(`/sessions/${seg(sessionId)}/claim`, null, { secret });
    if (!isRecord(body) || typeof body.helperToken !== 'string' || body.helperToken === '') {
      throw badResponse();
    }
    return {
      sessionId: typeof body.sessionId === 'string' ? body.sessionId : sessionId,
      helperToken: body.helperToken,
      limits: readLimits(body.limits),
    };
  }

  async issueUpload(sessionId: string, token: string): Promise<UploadTarget> {
    const body = await this.request(`/sessions/${seg(sessionId)}/photos`, token, {
      contentType: 'image/jpeg',
    });
    if (
      !isRecord(body) ||
      typeof body.photoId !== 'string' ||
      typeof body.url !== 'string' ||
      typeof body.expiresAt !== 'string' ||
      !isStringMap(body.headers)
    ) {
      throw badResponse();
    }
    return {
      photoId: body.photoId,
      url: body.url,
      headers: body.headers,
      expiresAt: body.expiresAt,
    };
  }

  async confirm(photoId: string, token: string): Promise<void> {
    await this.request(`/photos/${seg(photoId)}/confirm`, token, {});
  }

  async finish(sessionId: string, token: string, graceSeconds?: number): Promise<SessionStatus> {
    const payload = graceSeconds === undefined ? {} : { graceSeconds };
    return readStatus(await this.request(`/sessions/${seg(sessionId)}/finish`, token, payload));
  }

  async resume(sessionId: string, token: string): Promise<SessionStatus> {
    return readStatus(await this.request(`/sessions/${seg(sessionId)}/resume`, token, {}));
  }

  // Requester

  /** Open, rate limited. Not retried here: a lost answer leaves a session nobody uses. */
  async createSession(): Promise<CreatedSession> {
    const body = await this.request('/sessions', null, {});
    if (
      !isRecord(body) ||
      typeof body.sessionId !== 'string' ||
      typeof body.qrPngBase64 !== 'string' ||
      typeof body.requesterToken !== 'string' ||
      body.requesterToken === '' ||
      typeof body.expiresAt !== 'string'
    ) {
      throw badResponse();
    }
    return {
      sessionId: body.sessionId,
      qrPngBase64: body.qrPngBase64,
      requesterToken: body.requesterToken,
      expiresAt: body.expiresAt,
    };
  }

  async status(sessionId: string, token: string): Promise<SessionStatus> {
    return readStatus(await this.request(`/sessions/${seg(sessionId)}`, token));
  }

  /** The helper can send no more; photos already uploaded are still delivered. */
  async stop(sessionId: string, token: string): Promise<SessionStatus> {
    return readStatus(await this.request(`/sessions/${seg(sessionId)}/stop`, token, {}));
  }

  async revoke(sessionId: string, token: string): Promise<SessionStatus> {
    return readStatus(await this.request(`/sessions/${seg(sessionId)}/revoke`, token, {}));
  }

  async pendingPhotos(sessionId: string, token: string): Promise<PendingPhotos> {
    const body = await this.request(`/sessions/${seg(sessionId)}/photos`, token);
    const state = isRecord(body) ? SESSION_STATES.find((s) => s === body.state) : undefined;
    if (!isRecord(body) || !state || !Array.isArray(body.photos)) throw badResponse();
    return {
      state,
      photos: readPendingList(body.photos),
      uploading:
        typeof body.uploading === 'number' && Number.isInteger(body.uploading) && body.uploading > 0
          ? body.uploading
          : 0,
    };
  }

  async downloadUrl(photoId: string, token: string): Promise<DownloadTarget> {
    const body = await this.request(`/photos/${seg(photoId)}/download`, token);
    if (
      !isRecord(body) ||
      typeof body.photoId !== 'string' ||
      typeof body.url !== 'string' ||
      typeof body.expiresAt !== 'string'
    ) {
      throw badResponse();
    }
    return { photoId: body.photoId, url: body.url, expiresAt: body.expiresAt };
  }

  /** Safe to repeat. SESSION_GONE counts as done: the window closed after the photo was saved. */
  async ack(photoId: string, token: string): Promise<void> {
    try {
      await this.request(`/photos/${seg(photoId)}/ack`, token, {});
    } catch (error) {
      if (error instanceof ApiError && error.code === 'SESSION_GONE') return;
      throw error;
    }
  }

  /** No payload means GET. */
  private async request(path: string, token: string | null, payload?: object): Promise<unknown> {
    const headers: Record<string, string> = {};
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    if (token !== null) headers.Authorization = `Bearer ${token}`;

    let response: Response;
    try {
      response = await this.fetchFn(this.baseUrl + path, {
        method: payload === undefined ? 'GET' : 'POST',
        headers,
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new ApiError('NETWORK', null);
    }

    let body: unknown;
    try {
      const text = await response.text();
      body = text === '' ? null : (JSON.parse(text) as unknown);
    } catch {
      body = null;
    }
    if (!response.ok) throw errorFromResponse(response.status, body);
    return body;
  }
}

function seg(id: string): string {
  return encodeURIComponent(id);
}

function badResponse(): ApiError {
  return new ApiError('INTERNAL_ERROR', null, 'Unexpected response');
}

function readStatus(body: unknown): SessionStatus {
  if (!isRecord(body) || typeof body.sessionId !== 'string') throw badResponse();
  const state = SESSION_STATES.find((s) => s === body.state);
  if (!state) throw badResponse();
  return { sessionId: body.sessionId, state };
}

/** Entries without an id are dropped. */
export function readPendingList(raw: unknown): PendingPhoto[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item: unknown) =>
    isRecord(item) && typeof item.photoId === 'string' && item.photoId !== ''
      ? [
          {
            photoId: item.photoId,
            uploadedAt: typeof item.uploadedAt === 'string' ? item.uploadedAt : '',
          },
        ]
      : [],
  );
}

function readLimits(raw: unknown): Limits {
  const source = isRecord(raw) ? raw : {};
  const pick = (key: keyof Limits): number => {
    const value = source[key];
    return typeof value === 'number' && Number.isInteger(value) && value > 0
      ? value
      : DEFAULT_LIMITS[key];
  };
  return {
    maxInFlight: pick('maxInFlight'),
    maxPhotoBytes: pick('maxPhotoBytes'),
    uploadUrlTtlSeconds: pick('uploadUrlTtlSeconds'),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringMap(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((v) => typeof v === 'string');
}
