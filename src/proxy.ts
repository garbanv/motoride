import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic routing only (no DB): the real session check happens in the data layer.
 * (Guest-only pages redirect signed-in users themselves, after validating the session,
 * so a stale cookie can never cause a redirect loop.)
 * - Signed-out visitors to app pages → /login?next=…
 * - Keeps the session cookie's browser expiry sliding with activity.
 */
const SESSION_COOKIE = "mr_session";
const SESSION_TTL_S = 30 * 24 * 60 * 60;
const APP_PREFIXES = ["/dashboard", "/routes", "/navigate", "/settings", "/explore", "/u"];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const token = req.cookies.get(SESSION_COOKIE)?.value;

  if (!token && APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  const res = NextResponse.next();
  if (token) {
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_S,
    });
  }
  return res;
}

export const config = {
  // Pages only: skip API, Next internals, static files and the service worker.
  matcher: ["/((?!api|_next/static|_next/image|serwist|sw.js|manifest.webmanifest|icons|tiles|media|map-assets|vendor|favicon.ico|.*\\.(?:png|jpg|svg|webp|ico|txt|xml|pbf|mvt)$).*)"],
};
