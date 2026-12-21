import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE } from "@/lib/auth/session-token";

// Optimistic route guard only: checks that a session cookie exists.
// Real session validation and authorization happen in layouts/pages/actions.
const PROTECTED_PREFIXES = ["/admin", "/staff", "/select-branch", "/print"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hostname = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();

  // Rider subdomain: rider.shoppinher.app/* maps to the internal /rider/* route
  // group. Paths such as /rider/* remain directly reachable for local checks.
  const isRiderHost =
    hostname === "rider.shoppinher.app" ||
    hostname === "rider.localhost" ||
    hostname.startsWith("rider.");
  const isRiderPath = pathname === "/rider" || pathname.startsWith("/rider/");
  const skipRewrite =
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/brand") ||
    pathname.startsWith("/icon") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    pathname.includes(".");
  if (isRiderHost && !isRiderPath && !skipRewrite) {
    const url = request.nextUrl.clone();
    url.pathname = pathname === "/" ? "/rider" : `/rider${pathname}`;
    return NextResponse.rewrite(url);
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
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
