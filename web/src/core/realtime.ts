/**
 * Generic WebSocket (docs/backend/protocol-and-events.md), shared by both flows. The first message
 * is the auth; the token never goes in the URL. Close 4401 or 4410 means the session is gone (no
 * retry); any other close reconnects after 1, 2, 4, 8, 16, 30 s times the jitter, reset by each
 * snapshot. Each flow maps the messages it cares about.
 */

export interface SocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

export interface SocketOptions {
  createSocket?: (url: string) => SocketLike;
  sleep?: (ms: number) => Promise<void>;
  /** 0.5 to 1.0 by default. */
  jitter?: () => number;
}

export interface RealtimeDeps extends SocketOptions {
  url: string;
  token: string;
  onMessage: (type: string, data: unknown) => void;
  /** Close 4401 or 4410: the session is over for this token. */
  onGone: () => void;
  /** Any other close: the socket is down and a reconnect follows. */
  onDrop?: () => void;
}

export const CLOSE_UNAUTHORIZED = 4401;
export const CLOSE_GONE = 4410;
const BACKOFF_MS = [1000, 2000, 4000, 8000, 16_000, 30_000] as const;

/** The reconnect delay before jitter, for other retries that follow the same backoff. */
export function backoffMs(attempt: number): number {
  return BACKOFF_MS[Math.min(Math.max(attempt, 0), BACKOFF_MS.length - 1)] ?? 30_000;
}

export class Realtime {
  private socket: SocketLike | null = null;
  private stopped = false;
  private attempt = 0;
  /** Bumped to abandon a reconnect that is sleeping. */
  private generation = 0;
  private readonly createSocket: (url: string) => SocketLike;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly jitter: () => number;

  constructor(private readonly deps: RealtimeDeps) {
    this.createSocket = deps.createSocket ?? ((url) => new WebSocket(url) as unknown as SocketLike);
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.jitter = deps.jitter ?? (() => 0.5 + Math.random() / 2);
  }

  start(): void {
    this.stopped = false;
    this.generation += 1;
    this.connect();
  }

  /** Back on the page: if the socket dropped and a reconnect is waiting, connect at once. */
  reconnectNow(): void {
    if (this.stopped || this.socket) return;
    this.generation += 1;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.generation += 1;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onclose = null;
      socket.close(1000);
    }
  }

  private connect(): void {
    if (this.stopped) return;
    let socket: SocketLike;
    try {
      socket = this.createSocket(this.deps.url);
    } catch {
      void this.reconnect();
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      socket.send(JSON.stringify({ type: 'auth', token: this.deps.token }));
    };
    socket.onmessage = (event) => {
      this.handle(event.data);
    };
    socket.onerror = () => undefined;
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (event.code === CLOSE_GONE || event.code === CLOSE_UNAUTHORIZED) {
        this.stopped = true;
        this.deps.onGone();
        return;
      }
      this.deps.onDrop?.();
      void this.reconnect();
    };
  }

  private async reconnect(): Promise<void> {
    if (this.stopped) return;
    const generation = ++this.generation;
    const base = backoffMs(this.attempt);
    this.attempt += 1;
    await this.sleep(Math.round(base * this.jitter()));
    if (generation !== this.generation) return;
    this.connect();
  }

  private handle(raw: unknown): void {
    if (typeof raw !== 'string') return;
    let message: unknown;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof message !== 'object' || message === null) return;
    const { type, data } = message as { type?: unknown; data?: unknown };
    if (typeof type !== 'string') return;
    if (type === 'snapshot') this.attempt = 0;
    this.deps.onMessage(type, data);
  }
}
