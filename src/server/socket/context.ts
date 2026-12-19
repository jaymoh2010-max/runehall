import type { FastifyInstance } from "fastify";
import type { ClientToServerEvents } from "../../shared/types";
import type { TypedServer, TypedSocket } from "../socket";

/** What each per-family handler module needs from one socket connection. */
export interface SocketHandlerContext {
  io: TypedServer;
  app: FastifyInstance;
  socket: TypedSocket;
  /** Registers a rate-limited, session-checked handler (see `onSocket`). */
  on: <E extends keyof ClientToServerEvents>(event: E, handler: ClientToServerEvents[E]) => void;
}
