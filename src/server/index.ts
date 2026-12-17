import "./instance";
import fs from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { Server } from "socket.io";
import { attachUser } from "./auth";
import { getMembership } from "./access";
import { getAuditRetentionDays, pruneAuditLog } from "./audit";
import { registerAuthRoutes } from "./routes/auth";
import { registerAdminRoutes } from "./routes/admin";
import { registerAssetRoutes } from "./routes/assets";
import { registerCampaignRoutes } from "./routes/campaigns";
import { registerCharacterRoutes } from "./routes/characters";
import { registerCompendiumRoutes } from "./routes/compendium";
import { registerEncounterRoutes } from "./routes/encounters";
import { registerInviteRoutes } from "./routes/invites";
import { registerSystemRoutes } from "./routes/system";
import { registerTableRoutes } from "./routes/table";
import { registerUploadRoutes } from "./routes/uploads";
import { isTrustedOrigin, isTrustedProxyAddress, registerSecurity } from "./security";
import { setRevisionBroadcaster } from "./revisions";
import { backfillUploadedAssets } from "./assets";
import { db } from "./db";
import { campaignUserRoom, registerSocketServer, type TypedServer } from "./socket";
import { uploadReferencedInUserCampaigns } from "./uploadAccess";
import { uploadsDir } from "./util";
import { publicHealthStatus } from "./health";

// Local-first: the compendium is read from data/compendium at boot.
const port = Number(process.env.PORT || 3001);
// Loopback by default for native installs. Docker and reverse-proxy setups
// set HOST=0.0.0.0 explicitly.
const host = process.env.HOST || "127.0.0.1";

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL || "info",
    transport:
      process.env.NODE_ENV === "production"
        ? undefined
        : {
            target: "pino-pretty",
            options: { colorize: true, translateTime: "HH:MM:ss", ignore: "pid,hostname" },
          },
  },
  // Trust no proxy unless explicitly configured. Set TRUST_PROXY_HOPS=1 for a
  // single Caddy/Nginx, or 2 for a CDN + reverse proxy chain. A hop count alone
  // is not enough: the connecting address must also be loopback/private or be
  // listed in TRUST_PROXY_ADDRESSES (comma-separated IPs or IPv4 CIDRs).
  trustProxy: (address, hop) => {
    const hops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
    if (!Number.isFinite(hops) || hop >= hops) return false;
    return isTrustedProxyAddress(address);
  },
  bodyLimit: 3 * 1024 * 1024,
});

app.decorateRequest("user", null);
app.decorate("io", null as unknown as Server);
app.decorate(
  "broadcastCampaign",
  (
    campaignId: string,
    event: string,
    payload: unknown,
    target: "all" | "gm" | "players" | { user: string } | { users: string[] } = "all"
  ) => {
    const typed = app.io as unknown as TypedServer;
    if (!typed) return;
    const anyIo = typed as unknown as {
      to: (value: string) => {
        emit: (name: string, value: unknown) => void;
        except: (value: string) => { emit: (name: string, value: unknown) => void };
      };
    };
    if (target === "gm") {
      anyIo.to(`gm:${campaignId}`).emit(event, payload);
    } else if (target === "players") {
      anyIo.to(`campaign:${campaignId}`).except(`gm:${campaignId}`).emit(event, payload);
    } else if (typeof target === "object") {
      if ("users" in target) {
        for (const userId of [...new Set(target.users)]) {
          anyIo.to(campaignUserRoom(campaignId, userId)).emit(event, payload);
        }
      } else {
        anyIo.to(campaignUserRoom(campaignId, target.user)).emit(event, payload);
      }
    } else {
      anyIo.to(`campaign:${campaignId}`).emit(event, payload);
    }
  }
);

setRevisionBroadcaster((campaignId, revision) => {
  app.broadcastCampaign(campaignId, "campaign:revision", { revision });
});

const backfilledUploads = backfillUploadedAssets();
if (backfilledUploads) {
  app.log.info({ count: backfilledUploads }, "registered legacy uploads");
}

await app.register(cookie);
await app.register(multipart, {
  limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 10 },
});

registerSecurity(app);

app.addHook("preHandler", async (request) => {
  attachUser(request);
});

// Uploaded campaign files are private. The public URL is only a capability;
// require a session, and require campaign membership for campaign assets.
app.addHook("preHandler", async (request, reply) => {
  if (!request.url.startsWith("/uploads/")) return;
  if (!request.user) return reply.code(401).send({ error: "Sign in to continue." });
  let filename: string;
  try {
    filename = decodeURIComponent(request.url.slice("/uploads/".length).split("?")[0]);
  } catch {
    return reply.code(404).send({ error: "Not found." });
  }
  if (!/^[A-Za-z0-9._-]+$/.test(filename)) {
    return reply.code(404).send({ error: "Not found." });
  }
  const asset = db
    .prepare("SELECT campaign_id, uploaded_by FROM uploaded_assets WHERE filename = ?")
    .get(filename) as { campaign_id: string | null; uploaded_by: string | null } | undefined;
  if (!asset) return reply.code(404).send({ error: "Not found." });
  if (asset.campaign_id) {
    if (
      !getMembership(asset.campaign_id, request.user.id) &&
      !uploadReferencedInUserCampaigns(db, request.user.id, filename)
    ) {
      return reply.code(403).send({ error: "You can't view that asset." });
    }
  } else {
    // A campaign-less upload is normally a profile portrait. Avatars are
    // visible to signed-in users; every other orphaned upload stays with its
    // uploader (or an administrator) unless it is referenced by campaign
    // content the viewer can access.
    const isAvatar = db
      .prepare("SELECT 1 AS ok FROM users WHERE avatar_url = ? LIMIT 1")
      .get(`/uploads/${filename}`);
    const ownsAsset = Boolean(asset.uploaded_by && asset.uploaded_by === request.user.id);
    if (
      !isAvatar &&
      !ownsAsset &&
      !request.user.isAdmin &&
      !uploadReferencedInUserCampaigns(db, request.user.id, filename)
    ) {
      return reply.code(403).send({ error: "You can't view that asset." });
    }
  }
  reply.header("Cache-Control", "private, no-store");
});

app.get("/api/health", async (_request, reply) => {
  const health = publicHealthStatus();
  return reply.code(health.status).send({
    ok: health.ok,
    name: "Runehall",
    time: Date.now(),
  });
});

await registerAuthRoutes(app);
await registerAdminRoutes(app);
await registerAssetRoutes(app);
await registerCampaignRoutes(app);
await registerCharacterRoutes(app);
await registerCompendiumRoutes(app);
await registerEncounterRoutes(app);
await registerInviteRoutes(app);
await registerSystemRoutes(app);
await registerTableRoutes(app);
await registerUploadRoutes(app);

const auditRetentionDays = getAuditRetentionDays();
if (auditRetentionDays > 0) {
  const pruned = pruneAuditLog(auditRetentionDays);
  if (pruned.deleted > 0) {
    app.log.info(
      { deleted: pruned.deleted, retentionDays: auditRetentionDays },
      "Pruned expired audit entries"
    );
  }
}

await app.register(fastifyStatic, {
  root: uploadsDir(),
  prefix: "/uploads/",
  decorateReply: false,
  cacheControl: false,
});

const audioLibraryDir = path.resolve("media", "audio-library");
if (fs.existsSync(audioLibraryDir)) {
  await app.register(fastifyStatic, {
    root: audioLibraryDir,
    prefix: "/audio-library/",
    decorateReply: false,
    cacheControl: false,
    setHeaders: (reply) => {
      reply.header("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
    },
  });
}

const clientDir = path.resolve("dist", "client");
const hasClient = fs.existsSync(path.join(clientDir, "index.html"));
if (hasClient) {
  await app.register(fastifyStatic, {
    root: clientDir,
    prefix: "/",
    decorateReply: true,
    index: ["index.html"],
    cacheControl: false,
    setHeaders: (reply, filePath) => {
      const relative = path.relative(clientDir, filePath).replace(/\\/g, "/");
      if (relative.startsWith("assets/")) {
        reply.header("Cache-Control", "public, max-age=31536000, immutable");
      } else if (
        relative === "index.html" ||
        relative === "sw.js" ||
        relative === "manifest.webmanifest" ||
        relative === "offline.html"
      ) {
        reply.header("Cache-Control", "no-cache");
      } else {
        reply.header("Cache-Control", "public, max-age=3600");
      }
    },
  });
}

const io = new Server(app.server, {
  path: "/socket.io",
  // The client is same-origin. Do not reflect arbitrary browser origins.
  cors: { origin: false },
  allowRequest: (request, callback) => {
    callback(null, isTrustedOrigin(request.headers.origin, request.headers.host));
  },
  maxHttpBufferSize: 1_000_000,
});
registerSocketServer(io as TypedServer, app);
app.io = io as unknown as Server;

app.setNotFoundHandler((request, reply) => {
  if (request.url.startsWith("/api/") || request.url.startsWith("/uploads/")) {
    return reply.code(404).send({ error: "Not found." });
  }
  if (hasClient && request.method === "GET" && !path.extname(request.url.split("?")[0])) {
    reply.header("Cache-Control", "no-cache");
    return reply.sendFile("index.html");
  }
  return reply
    .code(404)
    .send({ error: "Client is not built. Run the Vite dev server or `npm run build`." });
});

app.setErrorHandler((error, request, reply) => {
  request.log.error(error);
  const err = error as { statusCode?: number; message?: string };
  const status = typeof err.statusCode === "number" && err.statusCode >= 400 ? err.statusCode : 500;
  if (status >= 500) {
    return reply.code(status).send({ error: "Something went wrong on the server." });
  }
  return reply.code(status).send({ error: err.message || "Request failed." });
});

const address = await app.listen({ port, host });
app.log.info(`Runehall listening at ${address}`);
app.log.info(`Local: http://localhost:${port}`);
if (!hasClient) {
  app.log.info("Client bundle not found yet — use `npm run dev` and open http://localhost:5173");
}

let shuttingDown = false;
const shutdown = async (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info(`${signal} received, shutting down...`);
  try {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 2_000);
      timer.unref();
      app.io.close(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    await app.close();
  } finally {
    process.exit(0);
  }
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
