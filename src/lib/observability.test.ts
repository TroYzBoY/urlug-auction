import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * A delivery failure is logged with what the provider said, not only with the
 * wrapper's "delivery failed" — that answer is the whole diagnosis.
 */
async function load() {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("DATABASE_URL", "postgres://user:pw@localhost:5432/urlug");
  return import("./observability");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("reportError", () => {
  it("logs the provider's answer under a delivery wrapper", async () => {
    const { reportError } = await load();
    const line = vi.spyOn(console, "error").mockImplementation(() => {});

    const wrapped = new Error("SMS delivery failed", {
      cause: new Error(
        "WeSend returned 402 subscription_required (request r1)",
      ),
    });
    reportError(wrapped, { event: "otp.delivery_failed" });

    const logged = JSON.parse(line.mock.calls[0]![0] as string);
    expect(logged).toMatchObject({
      event: "otp.delivery_failed",
      message: "SMS delivery failed",
      cause: "WeSend returned 402 subscription_required (request r1)",
    });
  });

  it("leaves cause out when there is none", async () => {
    const { reportError } = await load();
    const line = vi.spyOn(console, "error").mockImplementation(() => {});

    reportError(new Error("plain"), { event: "x" });

    expect(JSON.parse(line.mock.calls[0]![0] as string)).not.toHaveProperty(
      "cause",
    );
  });
});
