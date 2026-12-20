import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { FullConfig } from "@playwright/test";
import { Client } from "pg";
import { NOTICE_STORAGE_KEY, NOTICE_VERSION } from "../src/lib/legal";
import { NOTICE_ACCEPTED_STATE } from "./notice-state";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * BRING THE TEST DATABASE UP TO DATE BEFORE ANYTHING RUNS
 *
 * The suite used to assume `urlug_test` already had a current schema, and
 * nothing ever put one there — `webServer` just points `next dev` at the
 * database and starts. That assumption holds right up until somebody adds a
 * column, and then it fails in the least helpful way available.
 *
 * What it looks like when it goes wrong: every page that reads a session
 * answers 500, because `currentUser()` selects a column that is not there. So
 * the failures land on the assertions AFTER the login — "notification button
 * not found", "New lot button not found", "expected 404, received 500" — and
 * sixteen tests point at sixteen innocent places while the actual cause is one
 * missing `ALTER TABLE`. That happened, and cost more time to diagnose than the
 * change that caused it.
 *
 * `db/schema.sql` is written to be idempotent, so this is cheap on every run
 * and correct on a fresh database.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  writeNoticeAccepted(config);

  const url =
    process.env.TEST_DATABASE_URL ??
    "postgres://urlug:urlug@localhost:5432/urlug_test";

  /*
   * The same guard test/db.ts uses, for the same reason. These tests register
   * accounts and place bids; the difference between the test database and the
   * development one is a character in a URL that gets copy-pasted between
   * terminals.
   */
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    throw new Error(
      `Refusing to run e2e against "${name}". These tests write freely; the ` +
        "database name must end in _test. Set TEST_DATABASE_URL.",
    );
  }

  const client = new Client({ connectionString: url });
  try {
    await client.connect();
  } catch (cause) {
    throw new Error(
      `Cannot reach the test database at ${name}. Is it up? \`npm run db:up\``,
      { cause },
    );
  }

  try {
    await client.query(readFileSync("db/schema.sql", "utf8"));
  } finally {
    await client.end();
  }
}

/**
 * Every test starts as a visitor who has already accepted the entry notice
 * (src/components/site/EntryNotice.tsx) — otherwise the modal would sit over
 * every page and every click would land on it. Written from the version in
 * the source, so bumping NOTICE_VERSION needs no edit here. The notice's own
 * test starts from an empty state instead (notice.spec.ts).
 */
function writeNoticeAccepted(config: FullConfig): void {
  const origin = new URL(String(config.projects[0]!.use.baseURL)).origin;
  mkdirSync(dirname(NOTICE_ACCEPTED_STATE), { recursive: true });
  writeFileSync(
    NOTICE_ACCEPTED_STATE,
    JSON.stringify({
      cookies: [],
      origins: [
        {
          origin,
          localStorage: [{ name: NOTICE_STORAGE_KEY, value: NOTICE_VERSION }],
        },
      ],
    }),
  );
}
