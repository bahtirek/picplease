import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { SessionRole } from '../auth';
import { EVENT_BUS, type EventBus, type EventName, type Unsubscribe } from '../eventbus';
import { WS_CLOSE } from './realtime.constants';
import { RealtimeGateway, type ServerMessageType } from './realtime.gateway';

interface Route {
  type: ServerMessageType;
  /** One role, or both (each gets the same message). */
  to: SessionRole | 'both';
  /** Close the `to` role's sockets with this code after sending the message. */
  close?: number;
}

/**
 * Internal events and the WebSocket message each becomes. The message data is the event
 * payload (IDs and small scalars), e.g. `{ sessionId, photoId }` for `photo.ready`.
 */
export const SESSION_EVENT_ROUTES: Partial<Record<EventName, Route>> = {
  'session.claimed': { type: 'session.claimed', to: 'requester' },
  'session.expired': { type: 'session.expired', to: 'requester' },
  'session.revoked': { type: 'session.ended', to: 'helper' },
  // The requester stopped: the helper is told and its socket closed; the requester stays.
  'session.stopped': { type: 'session.ended', to: 'helper', close: WS_CLOSE.SESSION_GONE },
  // The helper can send no more: the requester's page says so; the window may still be open.
  'session.finished': { type: 'session.finished', to: 'both' },
  'photo.uploaded': { type: 'photo.ready', to: 'requester' },
  'delivery.window-closed': { type: 'window.closed', to: 'requester' },
};

@Injectable()
export class RealtimeListener implements OnModuleInit, OnModuleDestroy {
  private unsubscribers: Unsubscribe[] = [];

  constructor(
    @Inject(EVENT_BUS) private readonly bus: EventBus,
    private readonly gateway: RealtimeGateway,
  ) {}

  onModuleInit(): void {
    for (const [name, route] of Object.entries(SESSION_EVENT_ROUTES) as [EventName, Route][]) {
      this.unsubscribers.push(
        this.bus.subscribe(name, (payload) => {
          const { sessionId } = payload;
          if (typeof sessionId !== 'string') return;
          const roles: SessionRole[] = route.to === 'both' ? ['requester', 'helper'] : [route.to];
          for (const role of roles) {
            this.gateway.emitToSession(sessionId, route.type, { ...payload }, role);
            if (route.close !== undefined) this.gateway.closeSession(sessionId, role, route.close);
          }
        }),
      );
    }
  }

  onModuleDestroy(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
  }
}
