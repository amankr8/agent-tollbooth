import { NextRequest, NextResponse } from "next/server";
import { getTelemetrySnapshot } from "@/lib/telemetry";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "50");
  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(1, limitParam), 200)
    : 50;

  return NextResponse.json(await getTelemetrySnapshot(limit));
}
