import net from "node:net";
import type { FastifyInstance } from "fastify";
import { createRateLimiter } from "./rateLimit";
import { campaignImportBodyLimit, campaignImportMaxMb } from "./campaignImportLimits";

type Env = Record<string, string | undefined>;

/**
 * Fastify matches routes after percent-decoding, but `request.url` is still the
 * raw path. Use the matched route template whenever possible so every security
 * check sees the same canonical path as the handler. A safe one-time decode is
 * the fallback for unmatched requests (404s still go through the origin check).
 */
export function canonicalRequestPath(url: string, routeUrl?: string | null): string {
  const raw = (routeUrl || url).split("?")[0] || "/";
  try {
    const decoded = decodeURIComponent(raw);
    return decoded.startsWith("/") ? decoded : `/${decoded}`;
  } catch {
    return raw.startsWith("/") ? raw : `/${raw}`;
  }
}

function ipv4Number(address: string): number | null {
  if (net.isIP(address) !== 4) return null;
  return address
    .split(".")
    .map(Number)
    .reduce((value, part) => value * 256 + part, 0);
}

function inCidr(address: string, cidr: string): boolean {
  const [network, prefixText] = cidr.trim().split("/");
  const prefix = Number(prefixText);
  const addressValue = ipv4Number(address);
  const networkValue = ipv4Number(network);
  if (addressValue === null || networkValue === null || !Number.isInteger(prefix)) return false;
  if (prefix < 0 || prefix > 32) return false;
  if (prefix === 0) return true;
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  return (addressValue & mask) === (networkValue & mask);
}

function isPrivateOrLoopbackAddress(address: string): boolean {
  const normalized = address.replace(/^\[|\]$/g, "").replace(/%.+$/, "");
  const ipv4 = normalized.startsWith("::ffff:") ? normalized.slice(7) : normalized;
  if (net.isIP(ipv4) === 4) {
    return (
      inCidr(ipv4, "127.0.0.0/8") ||
      inCidr(ipv4, "10.0.0.0/8") ||
      inCidr(ipv4, "172.16.0.0/12") ||
      inCidr(ipv4, "192.168.0.0/16") ||
      inCidr(ipv4, "169.254.0.0/16")
    );
  }
  if (net.isIP(normalized) === 6) {
    const lower = normalized.toLowerCase();
    return (
      lower === "::1" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe8") ||
      lower.startsWith("fe9") ||
      lower.startsWith("fea") ||
      lower.startsWith("feb")
    );
  }
  return false;
}

/**
 * A hop count alone is not enough: a client connecting directly to the server
 * must not be able to spoof X-Forwarded-For. Only trust the configured proxy
 * addresses, loopback, and private/link-local networks. Public proxy addresses
 * must be listed explicitly in TRUST_PROXY_ADDRESSES.
 */
export function isTrustedProxyAddress(
  address: string | undefined,
  env: Env = process.env
): boolean {
  if (!address) return false;
  const normalized = address.replace(/^\[|\]$/g, "").replace(/%.+$/, "");
  const configured = (env.TRUST_PROXY_ADDRESSES ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const entry of configured) {
    if (entry.includes("/") ? inCidr(normalized, entry) : entry === normalized) return true;
  }
  return isPrivateOrLoopbackAddress(normalized);
}

function integerEnv(env: Env, key: string, fallback: number, min: number, max: number): number {
  const value = Number(env[key]);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function buildSecurityHeaders(env: Env = process.env): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
  const cspEnabled =
    env.ENABLE_CSP === "1" || (env.NODE_ENV === "production" && env.ENABLE_CSP !== "0");
  if (cspEnabled) {
    headers["Content-Security-Policy"] = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self' ws: wss:",
      "media-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self'",
    ].join("; ");
  }
  if (env.COOKIE_SECURE === "1") {
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }
  return headers;
}

export function isTrustedOrigin(
  origin: string | undefined,
  host: string | undefined,
  env: Env = process.env
): boolean {
  if (!origin) return true;
  if (origin === "null") return false;
  const trusted = (env.TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (trusted.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    return Boolean(host) && parsed.host.toLowerCase() === host!.toLowerCase();
  } catch {
    return false;
  }
}

export function registerSecurity(app: FastifyInstance): void {
  const env = process.env;
  const authLimiter = createRateLimiter({
    max: integerEnv(env, "AUTH_RATE_LIMIT_MAX", 30, 1, 10_000),
    windowMs: integerEnv(env, "AUTH_RATE_LIMIT_WINDOW_MS", 5 * 60_000, 1_000, 86_400_000),
  });
  const uploadLimiter = createRateLimiter({
    max: integerEnv(env, "UPLOAD_RATE_LIMIT_MAX", 60, 1, 10_000),
    windowMs: integerEnv(env, "UPLOAD_RATE_LIMIT_WINDOW_MS", 10 * 60_000, 1_000, 86_400_000),
  });
  const passwordLimiter = createRateLimiter({
    max: integerEnv(env, "PASSWORD_RATE_LIMIT_MAX", 10, 1, 10_000),
    windowMs: integerEnv(env, "PASSWORD_RATE_LIMIT_WINDOW_MS", 5 * 60_000, 1_000, 86_400_000),
  });
  const importLimiter = createRateLimiter({
    max: integerEnv(env, "IMPORT_RATE_LIMIT_MAX", 5, 1, 10_000),
    windowMs: integerEnv(env, "IMPORT_RATE_LIMIT_WINDOW_MS", 10 * 60_000, 1_000, 86_400_000),
  });
  const enforceOrigin = env.NODE_ENV === "production" || env.ENFORCE_ORIGIN === "1";
  const headers = buildSecurityHeaders(env);

  app.addHook("onRequest", async (request, reply) => {
    for (const [name, value] of Object.entries(headers)) reply.header(name, value);
    const path = canonicalRequestPath(request.url, request.routeOptions?.url);
    const method = request.method.toUpperCase();

    if (
      enforceOrigin &&
      ["POST", "PUT", "PATCH", "DELETE"].includes(method) &&
      !isTrustedOrigin(request.headers.origin, request.headers.host, env)
    ) {
      return reply.code(403).send({ error: "Cross-origin request blocked." });
    }

    if (path === "/api/auth/login" || path === "/api/auth/register") {
      const result = authLimiter.check(`${request.ip}:${path}`);
      if (!result.allowed) {
        reply.header("Retry-After", String(result.retryAfterSec));
        return reply.code(429).send({ error: "Too many attempts. Try again later." });
      }
    }

    if (method === "POST" && (path === "/api/uploads" || path === "/api/uploads/audio")) {
      const result = uploadLimiter.check(`${request.ip}:upload`);
      if (!result.allowed) {
        reply.header("Retry-After", String(result.retryAfterSec));
        return reply.code(429).send({ error: "Too many uploads. Try again later." });
      }
    }

    if (method === "POST" && path === "/api/auth/password") {
      const result = passwordLimiter.check(`${request.ip}:password`);
      if (!result.allowed) {
        reply.header("Retry-After", String(result.retryAfterSec));
        return reply.code(429).send({ error: "Too many password attempts. Try again later." });
      }
    }

    if (method === "POST" && path === "/api/campaigns/import") {
      const result = importLimiter.check(`${request.ip}:import`);
      if (!result.allowed) {
        reply.header("Retry-After", String(result.retryAfterSec));
        return reply.code(429).send({ error: "Too many campaign imports. Try again later." });
      }
      // Reject a declared oversized body before Fastify buffers and parses it.
      const declaredLength = Number(request.headers["content-length"]);
      if (Number.isFinite(declaredLength) && declaredLength > campaignImportBodyLimit()) {
        return reply.code(413).send({
          error: `Campaign archives are limited to ${campaignImportMaxMb()} MB.`,
        });
      }
    }
    if (method === "POST" && path === "/api/campaigns/demo") {
      const result = importLimiter.check(`${request.ip}:demo`);
      if (!result.allowed) {
        reply.header("Retry-After", String(result.retryAfterSec));
        return reply.code(429).send({ error: "Too many demo imports. Try again later." });
      }
    }
  });
}
