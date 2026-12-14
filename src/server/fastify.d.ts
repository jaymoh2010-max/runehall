import type { Server } from "socket.io";
import type { PublicUser } from "../shared/types";
import type { BroadcastTarget } from "../shared/tokenBroadcast";

declare module "fastify" {
  interface FastifyRequest {
    user: PublicUser | null;
  }

  interface FastifyInstance {
    io: Server;
    broadcastCampaign(
      campaignId: string,
      event: string,
      payload: unknown,
      target?: BroadcastTarget
    ): void;
  }
}
