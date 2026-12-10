import { NextResponse, type NextRequest } from "next/server";

// Sessions are signed cookies validated by each page and handler; the proxy
// does not authorize and has nothing to refresh.
export function proxy(request: NextRequest) {
  const response = NextResponse.next({ request });
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
