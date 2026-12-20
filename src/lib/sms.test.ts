import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE WESEND CONTRACT
 *
 * What goes over the wire to https://api.wesend.mn/v1/sms, pinned against its
 * documentation (https://wesend.mn/docs/sms): a Bearer key, and a body of
 * exactly `to` and `text`. A field WeSend does not know is a field it may
 * refuse, so the body is checked whole, not just for what it contains.
 *
 * `fetch` is stubbed; nothing here reaches the network.
 * ─────────────────────────────────────────────────────────────────────────────
 */

async function load(nodeEnv: string, key: string) {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.stubEnv("DATABASE_URL", "postgres://user:pw@localhost:5432/urlug");
  vi.stubEnv("SMS_API_KEY", key);
  vi.stubEnv("SMS_API_URL", "");
  return import("./sms");
}

function answer(status: number, body: unknown, headers: HeadersInit = {}) {
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () =>
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers,
      }),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("sending a text through WeSend", () => {
  it("posts {to, text} to WeSend with the key as a Bearer token", async () => {
    const sms = await load("production", "ws_example_live_key");
    const fetch = answer(200, { id: "m1", status: "sent", sandbox: false });

    await sms.sendDirect("99112233", "RubyX баталгаажуулах код: 123456");

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.wesend.mn/v1/sms");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      authorization: "Bearer ws_example_live_key",
      "content-type": "application/json",
    });
    expect(JSON.parse(init?.body as string)).toEqual({
      to: "99112233",
      text: "RubyX баталгаажуулах код: 123456",
    });
  });

  it("says why WeSend refused, without the text", async () => {
    const sms = await load("production", "ws_example_live_key");
    answer(
      402,
      { error: { code: "insufficient_credits", balance: 40, required: 80 } },
      { "x-request-id": "req_42" },
    );

    const sent = sms.sendDirect("99112233", "код: 654321");
    await expect(sent).rejects.toThrow(
      "WeSend returned 402 insufficient_credits (request req_42)",
    );
    await expect(sent).rejects.not.toThrow(/654321/);
  });

  it("still fails cleanly when the refusal is not JSON", async () => {
    const sms = await load("production", "ws_example_live_key");
    answer(502, undefined);

    await expect(sms.sendDirect("99112233", "hi")).rejects.toThrow(
      /^WeSend returned 502$/,
    );
  });

  it("logs instead of sending in development with no key", async () => {
    const sms = await load("development", "");
    const fetch = answer(200, {});
    const log = vi.spyOn(console, "info").mockImplementation(() => {});

    await sms.sendDirect("99112233", "код: 111111");

    expect(fetch).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("код: 111111"));
  });

  it("refuses to drop a text silently in production with no key", async () => {
    const sms = await load("production", "");
    const fetch = answer(200, {});

    await expect(sms.sendDirect("99112233", "hi")).rejects.toThrow(
      /not configured/,
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("a sandbox key", () => {
  it("is told apart from a live one", async () => {
    await load("development", "ws_test_abc");
    const { env } = await import("./env");
    expect(env.wesendSandbox).toBe(true);

    vi.stubEnv("SMS_API_KEY", "ws_example_live_key");
    expect(env.wesendSandbox).toBe(false);
  });
});
