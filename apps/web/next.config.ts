import type { NextConfig } from "next";

export default function config(): NextConfig {
  return {
    poweredByHeader: false,
    agentRules: false,
    transpilePackages: ["@ntumie/types", "@ntumie/config"],
    webpack(config) {
      config.resolve.extensionAlias = {
        ...config.resolve.extensionAlias,
        ".js": [".ts", ".tsx", ".js"],
      };
      return config;
    },
    logging: { incomingRequests: false },
    // Analytics (PostHog, US Cloud) through this origin: no third-party
    // origin in the page and fewer blocked events. See components/analytics.tsx.
    skipTrailingSlashRedirect: true,
    // Settings opens on Account, redirected before anything is drawn or read.
    async redirects() {
      return [{ source: "/settings", destination: "/settings/account", permanent: false }];
    },
    async rewrites() {
      return [
        {
          source: "/ingest/static/:path*",
          destination: "https://us-assets.i.posthog.com/static/:path*",
        },
        { source: "/ingest/:path*", destination: "https://us.i.posthog.com/:path*" },
      ];
    },
    experimental: { serverComponentsHmrCache: false },
    async headers() {
      return [
        {
          source: "/:path*",
          headers: [
            // Native POST needs a non-null Origin; disclose only the origin, never token-bearing paths.
            { key: "Referrer-Policy", value: "strict-origin" },
            { key: "X-Content-Type-Options", value: "nosniff" },
            { key: "X-Frame-Options", value: "DENY" },
          ],
        },
        {
          // Hashed build assets contain no user data. Let Next serve them with
          // immutable caching; documents, forms and other paths stay private
          // (server/edge-cache.ts may mark signed-out public pages for the edge).
          source: "/:path((?!_next/static/).*)",
          headers: [{ key: "Cache-Control", value: "private, no-store, max-age=0" }],
        },
      ];
    },
  };
}
