import type { NextConfig } from "next";
import { withSerwist } from "@serwist/turbopack";

const nextConfig: NextConfig = {
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  // Native modules / bundlers that must stay external on the server.
  serverExternalPackages: ["@node-rs/argon2", "sharp", "postgres"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Map tiles are proxied so they're same-origin (cacheable by the service worker for offline use).
  // TILES_URL is read at build time (it becomes part of the routing table), see the Dockerfile.
  async rewrites() {
    return [
      { source: "/tiles/:path*", destination: `${process.env.TILES_URL ?? "http://localhost:8090"}/:path*` },
      // Browsers ask for /favicon.ico regardless of <link rel=icon>; serve the app icon.
      { source: "/favicon.ico", destination: "/icon.png" },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Geolocation is needed for navigation; camera/mic are not.
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
        ],
      },
      {
        // Tiles and map assets are immutable per build of the extract; let browsers keep them.
        source: "/map-assets/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=2592000" }],
      },
      {
        source: "/serwist/:path*",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
    ];
  },
};

// withSerwist keeps esbuild external so the SW route can bundle the worker at runtime.
export default withSerwist(nextConfig);
