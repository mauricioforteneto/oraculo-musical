import { NextResponse } from "next/server";
import { sameOriginFormRequest } from "@/lib/access";
import { cookieNames, cookieOptions } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = process.env.APP_ORIGIN;
  if (!sameOriginFormRequest(request, origin)) return new Response("Origem não permitida", { status: 403 });
  const response = NextResponse.redirect(new URL("/login", origin!), 303);
  response.cookies.set(cookieNames(origin).session, "", cookieOptions(origin, 0));
  return response;
}
