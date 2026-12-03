import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { createRateLimiter } from "../src/server/rateLimit";
import {
  buildSecurityHeaders,
  canonicalRequestPath,
  isTrustedOrigin,
  isTrustedProxyAddress,
  registerSecurity,
} from "../src/server/security";

const originalEnv = { ...process.env };

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

async function securityApp(): Promise<ReturnType<typeof Fastify>> {
  const app = Fastify();
  registerSecurity(app);
  app.post("/api/auth/login", async () => ({ ok: true }));
  app.post("/api/auth/password", async () => ({ ok: true }));
  return app;
}

describe("rate limiting", () => {
  it("allows requests up to the limit and resets after the window", () => {
    let now = 1_000;
    const limiter = createRateLimiter({ max: 2, windowMs: 1_000, now: () => now });
    expect(limiter.check("ip").allowed).toBe(true);
    expect(limiter.check("ip").allowed).toBe(true);
    const blocked = limiter.check("ip");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBe(1);
    now += 1_000;
    expect(limiter.check("ip").allowed).toBe(true);
  });

  it("tracks keys independently", () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1_000, now: () => 1_000 });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("b").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
  });
});

describe("security headers", () => {
  it("sets baseline headers and enables CSP in production", () => {
    const headers = buildSecurityHeaders({ NODE_ENV: "production" });
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("SAMEORIGIN");
    expect(headers["Content-Security-Policy"]).toContain("script-src 'self'");
    expect(headers["Content-Security-Policy"]).toContain("style-src 'self' 'unsafe-inline'");
    expect(headers["Strict-Transport-Security"]).toBeUndefined();
  });

  it("allows CSP opt-in and opt-out", () => {
    expect(buildSecurityHeaders({ ENABLE_CSP: "1" })["Content-Security-Policy"]).toBeTruthy();
    expect(
      buildSecurityHeaders({ NODE_ENV: "production", ENABLE_CSP: "0" })["Content-Security-Policy"]
    ).toBeUndefined();
  });

  it("sets HSTS only when secure cookies are enabled", () => {
    expect(buildSecurityHeaders({ COOKIE_SECURE: "1" })["Strict-Transport-Security"]).toContain(
      "max-age=31536000"
    );
  });
});

describe("origin checks", () => {
  it("accepts same-host and explicitly trusted origins", () => {
    expect(isTrustedOrigin(undefined, "runehall.local:3001")).toBe(true);
    expect(isTrustedOrigin("https://runehall.local", "runehall.local")).toBe(true);
    expect(
      isTrustedOrigin("https://table.example.com", "runehall.local", {
        TRUSTED_ORIGINS: "https://table.example.com",
      })
    ).toBe(true);
  });

  it("rejects cross-host and null origins", () => {
    expect(isTrustedOrigin("https://evil.example", "runehall.local")).toBe(false);
    expect(isTrustedOrigin("null", "runehall.local")).toBe(false);
    expect(isTrustedOrigin("not a url", "runehall.local")).toBe(false);
  });
});

describe("canonical request paths", () => {
  it("prefers the matched route and decodes raw fallbacks", () => {
    expect(canonicalRequestPath("/%61pi/auth/login", "/api/auth/login")).toBe("/api/auth/login");
    expect(canonicalRequestPath("/api/auth/log%69n")).toBe("/api/auth/login");
    expect(canonicalRequestPath("/api/auth/login?next=%2F")).toBe("/api/auth/login");
    expect(canonicalRequestPath("/%2Fapi/auth/login")).toBe("//api/auth/login");
    expect(canonicalRequestPath("/bad%ZZ")).toBe("/bad%ZZ");
  });

  it("blocks an encoded login path from an untrusted origin", async () => {
    process.env.ENFORCE_ORIGIN = "1";
    process.env.AUTH_RATE_LIMIT_MAX = "100";
    const app = await securityApp();
    try {
      const response = await app.inject({
        method: "POST",
        url: "/%61pi/auth/login",
        headers: { host: "runehall.local", origin: "https://evil.example" },
      });
      expect(response.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });

  it("applies the login limiter to encoded paths", async () => {
    process.env.AUTH_RATE_LIMIT_MAX = "1";
    process.env.AUTH_RATE_LIMIT_WINDOW_MS = "60000";
    const app = await securityApp();
    try {
      const first = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        headers: { host: "runehall.local" },
      });
      const second = await app.inject({
        method: "POST",
        url: "/%61pi/auth/login",
        headers: { host: "runehall.local" },
      });
      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(429);
    } finally {
      await app.close();
    }
  });
});

describe("proxy trust", () => {
  it("trusts loopback and private proxy addresses but not public clients", () => {
    expect(isTrustedProxyAddress("127.0.0.1")).toBe(true);
    expect(isTrustedProxyAddress("::1")).toBe(true);
    expect(isTrustedProxyAddress("::ffff:10.4.2.1")).toBe(true);
    expect(isTrustedProxyAddress("192.168.1.20")).toBe(true);
    expect(isTrustedProxyAddress("172.20.1.2")).toBe(true);
    expect(isTrustedProxyAddress("203.0.113.10")).toBe(false);
    expect(isTrustedProxyAddress(undefined)).toBe(false);
  });

  it("accepts explicitly configured public proxies and CIDR ranges", () => {
    const env = { TRUST_PROXY_ADDRESSES: "203.0.113.10,198.51.100.0/24" };
    expect(isTrustedProxyAddress("203.0.113.10", env)).toBe(true);
    expect(isTrustedProxyAddress("198.51.100.42", env)).toBe(true);
    expect(isTrustedProxyAddress("198.51.101.42", env)).toBe(false);
  });
});
