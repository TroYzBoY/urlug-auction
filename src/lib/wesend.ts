import "server-only";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * WESEND (wesend.mn)
 *
 * The one provider behind both the texts (src/lib/sms.ts) and the email
 * (src/lib/email.ts): a REST API, the project's key as a Bearer token, and one
 * error shape for every endpoint. Each caller builds its own body; this sends
 * it and, when WeSend refuses, says why.
 *
 * Both channels spend the same project's credits: 80₮ an SMS part, 10₮ an
 * email. https://wesend.mn/docs
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Send one SMS — https://wesend.mn/docs/sms. */
export const WESEND_SMS_URL = "https://api.wesend.mn/v1/sms";

/** Send one email — https://wesend.mn/docs/email. */
export const WESEND_EMAIL_URL = "https://api.wesend.mn/v1/email";

export async function postToWesend(
  url: string,
  key: string,
  body: Record<string, string>,
): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(body),
    // A provider that hangs must not hold a Server Function open indefinitely.
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    /*
     * The body sent is never logged — it carries a code. WeSend's error code
     * is, because it is the whole diagnosis: `insufficient_credits` means top
     * up, `subscription_required` means the ДАН check, `unsupported_number`
     * means the number rather than the provider. The request id is what
     * WeSend's support asks for.
     */
    throw new Error(`WeSend returned ${res.status}${await reasonOf(res)}`);
  }
}

/** " insufficient_credits (request 9f…)", or "" when the body says nothing. */
async function reasonOf(res: Response): Promise<string> {
  const request = res.headers.get("x-request-id");
  let code: string | null = null;
  try {
    const body = (await res.json()) as { error?: { code?: unknown } };
    if (typeof body.error?.code === "string") code = body.error.code;
  } catch {
    /* Not JSON — a proxy's error page, or an empty body. */
  }
  return (
    (code ? ` ${code.slice(0, 64)}` : "") +
    (request ? ` (request ${request.slice(0, 64)})` : "")
  );
}
