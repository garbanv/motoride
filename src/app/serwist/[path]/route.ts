import { createSerwistRoute } from "@serwist/turbopack";

// Serves /serwist/sw.js (+ source map). Only GET and generateStaticParams are re-exported:
// Cache Components disallows the `dynamic` / `revalidate` segment options.
const BUILD_REVISION = process.env.NEXT_BUILD_ID ?? String(Date.now());

const route = createSerwistRoute({
  swSrc: "src/sw/sw.ts",
  useNativeEsbuild: true,
  // Static pages that must open with no network. Revision changes every build.
  additionalPrecacheEntries: ["/offline", "/saved", "/ride"].map((url) => ({ url, revision: BUILD_REVISION })),
  // Map fonts/icons are cached on demand (and by "Save offline"), not shipped to every install.
  globIgnores: ["public/map-assets/**"],
});

export const generateStaticParams = route.generateStaticParams;
export const GET = route.GET;
