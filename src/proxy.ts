import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE } from "@/lib/auth/session-token";

// Optimistic route guard only: checks that a session cookie exists.
// Real session validation and authorization happen in layouts/pages/actions.
// The rider portal host (rider.shoppinher.app) is mapped to /rider/* by Nginx.
// The customer tracker host (tracker.shoppinher.app) is served by the same app:
//   /            -> Find my orders (/my-orders)
//   /<code>      -> tracker (/t/<code>)
//   /pay/<code>  -> tracker (/t/<code>)
//   /t/<code>    -> canonical short URL /<code>
const PROTECTED_PREFIXES = ["/admin", "/staff", "/select-branch", "/print"];
const TRACKING_TOKEN_RE = /^[0-9A-HJKMNP-TV-Z]{12}$/i;

function trackerToken(segment: string): string | null {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return null;
  }
  const token = decoded.trim().toUpperCase();
  return TRACKING_TOKEN_RE.test(token) ? token : null;
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  const isTrackerHost = host === "tracker.shoppinher.app" || host.startsWith("tracker.");

  if (isTrackerHost) {
    if (pathname === "/") {
      return NextResponse.rewrite(new URL("/my-orders", request.url));
    }
    const payMatch = /^\/pay\/([^/]+)\/?$/.exec(pathname);
    if (payMatch) {
      const token = trackerToken(payMatch[1]);
      if (token) return NextResponse.rewrite(new URL(`/t/${token}${search}`, request.url));
    }
    const aliasMatch = /^\/t\/([^/]+)\/?$/.exec(pathname);
    if (aliasMatch) {
      const token = trackerToken(aliasMatch[1]);
      if (token) return NextResponse.redirect(new URL(`/${token}${search}`, request.url), 308);
    }
    const single = /^\/([^/]+)\/?$/.exec(pathname);
    if (single) {
      const token = trackerToken(single[1]);
      if (token) return NextResponse.rewrite(new URL(`/t/${token}${search}`, request.url));
    }
  }

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (!isProtected) return NextResponse.next();

  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE)?.value);
  if (hasSessionCookie) return NextResponse.next();

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  if (pathname !== "/admin" && pathname !== "/staff") {
    loginUrl.searchParams.set("next", `${pathname}${search}`);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|brand|favicon.ico|sw.js|manifest.webmanifest|.*\\.[a-zA-Z0-9]+$).*)",
  ],
};
