import { crc32, inflateRawSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import {
  addLotImage,
  balanceFor,
  chooseDate,
  finalRoundEndingIn,
  makeAdmin,
  makeBidder,
  makeLiveLot,
  reset,
  scheduleOf,
  signIn,
} from "./fixtures";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ADMIN DASHBOARD
 *
 * Two things only a browser can prove: that a lot typed into the form reaches
 * the catalogue, and that the export button hands back a file Excel can open.
 *
 * The authorisation checks matter as much as the features. `/admin` and
 * `/admin/export` both answer 404 rather than 403 to anyone without the role,
 * so neither confirms its own existence to somebody guessing at URLs — and a
 * test that only signed in as an admin would never notice if that stopped
 * being true.
 * ─────────────────────────────────────────────────────────────────────────────
 */

test.beforeEach(async () => {
  await reset();
});

test("the dashboard and the export are 404 for an ordinary bidder", async ({
  page,
}) => {
  const bidder = await makeBidder("99110010", "Т-210");
  await signIn(page, bidder);

  expect((await page.goto("/admin"))?.status()).toBe(404);
  expect((await page.goto("/admin/export"))?.status()).toBe(404);
});

test("an admin creates a lot and it appears in the catalogue", async ({
  page,
}) => {
  const admin = await makeAdmin("99110011", "Т-211");
  await signIn(page, admin);
  await page.goto("/admin");

  await page.getByRole("button", { name: /Шинэ лот/ }).click();

  // The id and the code wait under «Нэмэлт мэдээлэл», folded away.
  await page.getByText("Нэмэлт мэдээлэл").click();
  await page.getByLabel(/Лотын дугаар/).fill("E90");
  await page.getByLabel(/^Код$/).fill("ЛОТ E90");
  await page.getByLabel(/Лотын нэр/).fill("Шалгах эдлэл");
  await page.getByLabel(/Нэг дарах үнэ/).fill("4");

  // The preview redraws the card as it is typed.
  const preview = page.getByRole("complementary", { name: "Урьдчилан харах" });
  await expect(preview.getByText("Шалгах эдлэл")).toBeVisible();
  await expect(preview.getByText("ЛОТ E90").first()).toBeVisible();

  /*
   * A week out, at 20:00. A lot that opens in the past would be promoted by the
   * ticker before the assertion below could see it scheduled.
   *
   * The time is the point. The form's value has no zone, the e2e server runs
   * in UTC as production does (playwright.config.ts), and 20:00 chosen must
   * come back as 20:00 — Ulaanbaatar time — not as 04:00.
   */
  const day = new Date(Date.now() + 7 * 24 * 3600_000)
    .toISOString()
    .slice(0, 10);
  await chooseDate(
    page.locator("label").filter({ hasText: "Эхлэх" }),
    `${day}T20:00`,
  );

  await page.getByRole("button", { name: /^Үүсгэх$/ }).click();

  /*
   * The row, not the confirmation. Both say "ЛОТ E90" — asserting on the text
   * alone would pass on the success message while the table stayed empty, which
   * is the half of this that is worth testing.
   */
  await expect(page.getByRole("link", { name: /ЛОТ E90/ })).toBeVisible({
    timeout: 10_000,
  });
  await expect(
    page.getByRole("row").filter({ hasText: "ЛОТ E90" }),
  ).toContainText("· 20:00");

  // And it is a real lot, not just a row: the catalogue serves its page.
  const response = await page.goto("/auction/E90");
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Шалгах эдлэл" }),
  ).toBeVisible();
});

test("a lot needs only its name, its press price and its time", async ({
  page,
}) => {
  const admin = await makeAdmin("99110017", "Т-217");
  await signIn(page, admin);
  await page.goto("/admin");

  await page.getByRole("button", { name: /Шинэ лот/ }).click();
  await page.getByLabel(/Лотын нэр/).fill("Нэргүй эдлэл");
  // The press price keeps its default of 1; the id and code are left empty.
  const day = new Date(Date.now() + 7 * 24 * 3600_000)
    .toISOString()
    .slice(0, 10);
  await chooseDate(
    page.locator("label").filter({ hasText: "Эхлэх" }),
    `${day}T20:00`,
  );
  await page.getByRole("button", { name: /^Үүсгэх$/ }).click();

  // Given the next free number, which is its code too.
  const row = page.getByRole("row").filter({ hasText: "Нэргүй эдлэл" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(
    row.getByRole("link", { name: /^\d{3} Нэргүй эдлэл$/ }),
  ).toBeVisible();
});

test("a lot can be created with nothing filled in", async ({ page }) => {
  const admin = await makeAdmin("99110018", "Т-218");
  await signIn(page, admin);
  await page.goto("/admin");

  await page.getByRole("button", { name: /Шинэ лот/ }).click();
  await page.getByRole("button", { name: /^Үүсгэх$/ }).click();

  // Named after its number, and scheduled — an hour out, not opened at once.
  const row = page
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name: /^(\d{3}) Лот \1$/ }) });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(row).toContainText("Удахгүй");
});

test("an admin sets each round's length and bid clock", async ({ page }) => {
  const admin = await makeAdmin("99110019", "Т-219");
  await signIn(page, admin);
  await page.goto("/admin");

  await page.getByRole("button", { name: /Шинэ лот/ }).click();
  await page.locator('input[name="title"]').fill("Хуваарьтай лот");
  // The table starts on the house schedule, so only what changes is typed.
  await expect(page.locator('input[name="roundMin1"]')).toHaveValue("25");
  await expect(page.locator('input[name="roundClock6"]')).toHaveValue("5");
  await page.locator('input[name="roundMin1"]').fill("10");
  await page.locator('input[name="roundClock1"]').fill("90");
  await page.locator('input[name="roundMin6"]').fill("20");
  await expect(page.getByText("Нийт: 2 цаг 10 минут")).toBeVisible();
  await page.getByRole("button", { name: /^Үүсгэх$/ }).click();

  // The lots table's row link, "<number> <name>" — not the form's preview card.
  const link = page.getByRole("link", { name: /^\d{3} Хуваарьтай лот$/ });
  await expect(link).toBeVisible({ timeout: 10_000 });
  const lotId = (await link.getAttribute("href"))!.split("/").pop()!;

  const schedule = await scheduleOf(lotId);
  expect(schedule.minutes).toEqual([10, 25, 25, 25, 25, 20]);
  expect(schedule.clockSecs).toEqual([90, 180, 60, 30, 15, 5]);
  // The first clocks are written from the lot's own round 1. Round lengths
  // run 60 times faster under test; bid clocks never do.
  expect(schedule.roundEndsMs).toBe((10 * 60_000) / 60);
  expect(schedule.bidClockEndsMs).toBe(90_000);

  await page.goto(`/auction/${lotId}`);
  await expect(
    page.getByText(
      "6 тойрог · 2 цаг 10 минут · дарах хугацаа 1 мин 30 сек → 5 сек",
    ),
  ).toBeVisible();
});

test("an admin downloads the money export as a readable workbook", async ({
  page,
}) => {
  const admin = await makeAdmin("99110012", "Т-212");
  await signIn(page, admin);
  await page.goto("/admin");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: /Excel татах/ }).click(),
  ]);

  expect(download.suggestedFilename()).toMatch(
    /^rubyx-tulbur-\d{4}-\d{2}-\d{2}\.xlsx$/,
  );

  const path = await download.path();
  expect(path).toBeTruthy();

  const { readFileSync } = await import("node:fs");
  const buf = readFileSync(path!);

  /*
   * Unpacked rather than merely weighed. A wrong offset or a wrong checksum
   * produces a file of exactly the right size that Excel refuses to open, and
   * "the response had bytes in it" would pass for that.
   */
  const files = unzip(buf);
  expect([...files.keys()]).toContain("xl/workbook.xml");
  const book = files.get("xl/workbook.xml")!;
  for (const tab of ["Цэнэглэлт", "Лотын төлбөр", "Гүйлгээ"]) {
    expect(book).toContain(tab);
  }
  expect(files.has("xl/worksheets/sheet3.xml")).toBe(true);
});

test("an admin opens an account for somebody, and it signs straight in", async ({
  page,
}) => {
  const admin = await makeAdmin("99110013", "Т-213");
  await signIn(page, admin);
  await page.goto("/admin?tab=users");

  await page.getByRole("button", { name: /Шинэ хэрэглэгч/ }).click();
  await page.getByLabel(/^Овог$/).fill("Батбаяр");
  await page.getByLabel(/^Нэр$/).fill("Сарнай");
  await page.getByLabel(/Утасны дугаар/).fill("8811 2233");
  await chooseDate(
    page.locator("label").filter({ hasText: "Төрсөн огноо" }),
    "1990-05-01",
  );
  await page.getByLabel(/^Нууц үг$/).fill("desk-password-1");
  await page.getByLabel(/нөхцөл, нууцлалын бодлогыг зөвшөөрсөн/).check();
  await page.getByRole("button", { name: /Бүртгэл үүсгэх/ }).click();

  await expect(page.getByText(/Бүртгэл үүслээ — паддл Т-/)).toBeVisible({
    timeout: 10_000,
  });

  /*
   * Signed in as the new account through the real form. No code step: the
   * operator vouched for the number, so the account is verified already — the
   * thing that would otherwise strand it behind an SMS nobody is sending.
   */
  await page.context().clearCookies();
  await signIn(page, {
    phone: "88112233",
    password: "desk-password-1",
    paddle: "",
  });
});

test("an admin gives free points with only the amount typed", async ({
  page,
}) => {
  await makeBidder("99110014", "Т-214", 0);
  const admin = await makeAdmin("99110015", "Т-215");
  await signIn(page, admin);
  await page.goto("/admin?tab=users");

  const row = page.getByRole("row", { name: /Т-214/ });
  await row.getByRole("button", { name: "Удирдах" }).click();

  // The free points are the only money control left; no payment, no correction.
  await expect(row.getByPlaceholder("Дүн (₮)")).toHaveCount(0);
  await expect(row.getByPlaceholder("±оноо")).toHaveCount(0);

  await row.getByPlaceholder(/^Оноо \(1–/).fill("25");
  await row.getByRole("button", { name: /^Бэлэглэх$/ }).click();

  await expect(row.getByText(/25 оноо бэлэглэлээ/)).toBeVisible({
    timeout: 10_000,
  });
  expect(await balanceFor("99110014")).toBe(25);
});

test("an admin opens an account with nothing but a phone number", async ({
  page,
}) => {
  const admin = await makeAdmin("99110016", "Т-216");
  await signIn(page, admin);
  await page.goto("/admin?tab=users");

  await page.getByRole("button", { name: /Шинэ хэрэглэгч/ }).click();
  await page.getByLabel(/Утасны дугаар/).fill("6611 2233");
  await page.getByRole("button", { name: /Бүртгэл үүсгэх/ }).click();

  // The password it made is shown once, and it signs the account in.
  const message = page.getByText(/Бүртгэл үүслээ — паддл Т-.*Нууц үг: /);
  await expect(message).toBeVisible({ timeout: 10_000 });
  const password = /Нууц үг: ([a-z0-9]{10})/.exec(
    (await message.textContent()) ?? "",
  )![1]!;

  await page.context().clearCookies();
  await signIn(page, { phone: "66112233", password, paddle: "" });
});

test("an admin replaces a lot's photograph by uploading one, and the room shows it", async ({
  page,
}) => {
  await makeLiveLot("U01");
  const admin = await makeAdmin("99110016", "Т-216");
  await signIn(page, admin);
  await page.goto("/admin/lots/U01");

  // Resized in the browser, uploaded, and appended to the gallery as a line.
  await page
    .locator('input[type="file"]')
    .setInputFiles("public/media/lots/101/01.jpg");
  const gallery = page.locator('textarea[name="images"]');
  await expect(gallery).toHaveValue(/^\/api\/images\/[a-f0-9]{64}$/, {
    timeout: 15_000,
  });
  const path = await gallery.inputValue();

  await page.getByRole("button", { name: "Хадгалах" }).click();
  await expect(page.getByText(/шинэчлэгдлээ/)).toBeVisible({ timeout: 10_000 });

  // Served back as a JPEG — the re-encoded one, not the original file.
  const image = await page.request.get(path);
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toBe("image/jpeg");

  // The room's picture on a phone is that upload.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/auction/U01");
  await expect(page.locator(".lot-plate img")).toHaveAttribute(
    "src",
    new RegExp(encodeURIComponent(path)),
  );
});

/*
 * CC BY wants the credit wherever the image appears. There is no separate
 * credits page any more; the room's details sheet carries it beside the cover.
 */
test("a licensed photograph is credited beside it in the room", async ({
  page,
}) => {
  await makeLiveLot("C01");
  await addLotImage(
    "C01",
    "/media/lots/101/01.jpg",
    "Зураг: Тест Зохиогч (CC BY 4.0)",
  );

  await page.goto("/auction/C01");
  await page
    .getByRole("button", { name: /Дэлгэрэнгүй/ })
    .first()
    .click();
  await expect(
    page.getByRole("dialog").getByText("Зураг: Тест Зохиогч (CC BY 4.0)"),
  ).toBeVisible();
});

/** Enough of a ZIP reader to prove the download is a real archive. */
function unzip(buf: Buffer): Map<string, string> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  expect(eocd).toBeGreaterThanOrEqual(0);

  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, string>();

  for (let n = 0; n < count; n++) {
    const expectedCrc = buf.readUInt32LE(at + 16);
    const compressed = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const localAt = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen);

    const dataAt =
      localAt +
      30 +
      buf.readUInt16LE(localAt + 26) +
      buf.readUInt16LE(localAt + 28);
    const raw = inflateRawSync(buf.subarray(dataAt, dataAt + compressed));
    expect(crc32(raw), `checksum for ${name}`).toBe(expectedCrc);
    out.set(name, raw.toString("utf8"));

    at += 46 + nameLen + extraLen + commentLen;
  }

  return out;
}

test("the lots table moves on its own when a lot ends, without a reload", async ({
  page,
}) => {
  await makeLiveLot("END1");
  await finalRoundEndingIn("END1", 6_000);
  const admin = await makeAdmin("99110017", "Т-217");
  await signIn(page, admin);
  await page.goto("/admin");

  const row = page.getByRole("row", { name: /Хүрэл цоморлиг/ });
  await expect(row).toContainText("ШУУД");
  // Nobody pressed, so it ends unsold — and the open page shows it.
  await expect(row).toContainText("Худалдагдаагүй", { timeout: 20_000 });
  await expect(row).not.toContainText("ШУУД");
});

test("the users tab finds an account by paddle, name or phone", async ({
  page,
}) => {
  const admin = await makeAdmin("99110018", "Т-218");
  await makeBidder("88115566", "Т-555");
  await makeBidder("99447788", "Т-321");
  await signIn(page, admin);
  await page.goto("/admin?tab=users");

  const search = page.getByRole("searchbox");
  await search.fill("т-555");
  await expect(page.getByRole("cell", { name: "Т-555" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Т-321" })).toHaveCount(0);

  await search.fill("9944 77");
  await expect(page.getByRole("cell", { name: "Т-321" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Т-555" })).toHaveCount(0);

  await search.fill("zzzz");
  await expect(
    page.getByText(/«zzzz» гэсэн хэрэглэгч олдсонгүй/),
  ).toBeVisible();
});

test("an admin deletes a lot, and a bidder's points come back", async ({
  page,
  browser,
}) => {
  await makeLiveLot("DEL1");
  const bidder = await makeBidder("99110021", "Т-221");
  const ctx = await browser.newContext();
  const room = await ctx.newPage();
  await signIn(room, bidder);
  await room.goto("/auction/DEL1");
  const before = await balanceFor("99110021");
  const pressed = room.waitForResponse((r) => r.url().includes("/press"));
  await room.getByRole("button", { name: /^Дарах/ }).click();
  await pressed;
  await expect.poll(() => balanceFor("99110021")).toBeLessThan(before);
  await ctx.close();

  const admin = await makeAdmin("99110022", "Т-222");
  await signIn(page, admin);
  await page.goto("/admin/lots/DEL1");

  await page.getByRole("button", { name: "Устгах" }).click();
  await expect(page.getByText(/бүр мөсөн устгагдана/)).toBeVisible();
  await page.getByRole("button", { name: "Тийм, устга" }).click();

  // Its own page is gone, so the admin lands back on the desk.
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("row", { name: /Хүрэл цоморлиг/ })).toHaveCount(
    0,
  );
  expect(await balanceFor("99110021")).toBe(before);

  const gone = await page.goto("/auction/DEL1");
  expect(gone?.status()).toBe(404);
});

test("a finished lot can be deleted from the lots table", async ({ page }) => {
  await makeLiveLot("DEL2");
  await finalRoundEndingIn("DEL2", 1_000);
  const admin = await makeAdmin("99110023", "Т-223");
  await signIn(page, admin);
  await page.goto("/admin");

  const row = page.getByRole("row", { name: /Хүрэл цоморлиг/ });
  await expect(row).toContainText("Худалдагдаагүй", { timeout: 20_000 });
  await row.getByRole("button", { name: "Устгах" }).click();
  await expect(row.getByText(/Зарцуулсан оноо буцаагдахгүй/)).toBeVisible();
  await row.getByRole("button", { name: "Тийм, устга" }).click();

  await expect(page.getByRole("row", { name: /Хүрэл цоморлиг/ })).toHaveCount(
    0,
  );
});
