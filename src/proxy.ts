import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE } from "@/lib/auth/session-token";

// Optimistic route guard only: checks that a session cookie exists.
// Real session validation and authorization happen in layouts/pages/actions.
// The rider portal host (rider.shoppinher.app) is mapped to /rider/* by Nginx.
// The customer tracker host (tracker.shoppinher.app) is mapped by Nginx to the
// same app routes (/ -> /my-orders, /<token> and /pay/<token> -> /t/<token>).
const PROTECTED_PREFIXES = ["/admin", "/staff", "/select-branch", "/print"];
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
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
