import { headers } from "next/headers";
import type { NextRequest } from "next/server";
import type { BidResult } from "@/lib/api";
import { pressLot } from "@/lib/press";

/**
 * One press of a lot's button — see `pressLot` for what it checks and charges,
 * and for why this is a route rather than a Server Function.
 */
export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/room/[lotId]/press">,
) {
  /*
   * Same-origin only. The session cookie is SameSite=Lax, so a cross-site POST
   * arrives without it and is refused as signed out already; this is the
   * second lock, the one Server Functions got from Next without asking.
   */
  const h = await headers();
  if (
    !sameOrigin(h.get("origin"), h.get("x-forwarded-host") ?? h.get("host"))
  ) {
    return answer({ ok: false, reason: "error" }, 403);
  }

  const { lotId } = await ctx.params;
  const body: unknown = await request.json().catch(() => null);
  const key =
    body && typeof body === "object" && "idempotencyKey" in body
      ? String(body.idempotencyKey)
      : "";

  return answer(await pressLot(lotId, key));
}

function sameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function answer(result: BidResult, status = 200): Response {
  return Response.json(result, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
