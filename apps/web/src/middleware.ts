import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { getTollboothMiddleware } from "@/lib/tollbooth";

export const config = {
  runtime: "nodejs",
  matcher: ["/blog/:path*"],
};

const handleTollbooth = getTollboothMiddleware();

export async function middleware(request: NextRequest, event: NextFetchEvent) {
  const response = await handleTollbooth(request, (promise) => {
    event.waitUntil(promise);
  });

  if (response) {
    return response;
  }

  return NextResponse.next();
}
