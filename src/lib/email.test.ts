import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * WHERE A RESET EMAIL GOES
 *
 * WeSend by default, on the same key as the texts; SMTP when SMTP_HOST is set,
 * because setting it is a deliberate choice to leave WeSend. The WeSend body is
 * pinned whole against https://wesend.mn/docs/email: it has no From address,
 * only a sender name.
 *
 * `fetch` and nodemailer are stubbed; nothing here reaches the network.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const sendMail = vi.fn(async () => ({}));
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail }) },
}));

async function load(nodeEnv: string, vars: Record<string, string>) {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.stubEnv("DATABASE_URL", "postgres://user:pw@localhost:5432/urlug");
  vi.stubEnv("SMS_API_KEY", "");
  vi.stubEnv("SMTP_HOST", "");
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value);
  return import("./email");
}

function answer(status: number, body: unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () => new Response(JSON.stringify(body), { status }),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sendMail.mockClear();
});

describe("a reset email", () => {
  it("goes through WeSend on the SMS key, under the house's name", async () => {
    const email = await load("production", {
      SMS_API_KEY: "ws_example_live_key",
    });
    const fetch = answer(202, { id: "e1", status: "queued" });

    await email.sendEmail("a@example.mn", "RubyX — код", "Код: 123456");

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.wesend.mn/v1/email");
    expect(init?.headers).toMatchObject({
      authorization: "Bearer ws_example_live_key",
    });
    expect(JSON.parse(init?.body as string)).toEqual({
      to: "a@example.mn",
      subject: "RubyX — код",
      text: "Код: 123456",
      from_name: "RubyX",
    });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("fails with WeSend's reason when it refuses", async () => {
    const email = await load("production", {
      SMS_API_KEY: "ws_example_live_key",
    });
    answer(402, { error: { code: "subscription_required" } });

    await expect(
      email.sendEmail("a@example.mn", "s", "Код: 123456"),
    ).rejects.toThrow("WeSend returned 402 subscription_required");
  });

  it("goes over SMTP instead when SMTP_HOST is set", async () => {
    const email = await load("production", {
      SMS_API_KEY: "ws_example_live_key",
      SMTP_HOST: "smtp.example.mn",
      SMTP_FROM: "RubyX <no-reply@rubyx.mn>",
    });
    const fetch = answer(202, {});

    await email.sendEmail("a@example.mn", "s", "body");

    expect(fetch).not.toHaveBeenCalled();
    expect(sendMail).toHaveBeenCalledWith({
      from: "RubyX <no-reply@rubyx.mn>",
      to: "a@example.mn",
      subject: "s",
      text: "body",
    });
  });

  it("is logged, not sent, in development with neither", async () => {
    const email = await load("development", {});
    const fetch = answer(202, {});
    const log = vi.spyOn(console, "info").mockImplementation(() => {});

    await email.sendEmail("a@example.mn", "s", "Код: 222222");

    expect(fetch).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("Код: 222222"));
  });

  it("refuses to drop silently in production with neither", async () => {
    const email = await load("production", {});
    answer(202, {});

    await expect(email.sendEmail("a@example.mn", "s", "b")).rejects.toThrow(
      /not configured/,
    );
  });
});
