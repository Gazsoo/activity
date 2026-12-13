import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@activity/shared';

export type ActivitySocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function createActivitySocket(): ActivitySocket {
  return io({
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
    transports: ['websocket', 'polling'],
  });
}
