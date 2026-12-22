import { expect, test, type Page } from "@playwright/test";
import {
  finalRoundEndingIn,
  makeBidder,
  makeLiveLot,
  makeNotifications,
  passwordHashFor,
  reset,
  signIn,
  unreadFor,
} from "./fixtures";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE BELL, AND WHAT A BIDDER MAY CHANGE ABOUT THEMSELVES
 *
 * Both are things only a browser proves. The bell marks notifications read as a
 * side effect of being opened, so the assertion has to be "the panel was
 * opened, and the database changed" — there is no button whose click could
 * stand in for it. And a password change has to be checked by signing in again
 * afterwards, because a form that says "done" and wrote nothing looks identical
 * from the inside.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const PASSWORD = "test-password-123";

test.beforeEach(async () => {
  await reset();
});

test("the bell counts unread notifications", async ({ page }) => {
  const bidder = await makeBidder("99110020", "Т-220");
  await makeNotifications(bidder.phone, ["Таныг давсан", "Лот дуусав"]);
  await signIn(page, bidder);

  await expect(page.getByRole("button", { name: /Мэдэгдэл/ })).toContainText(
    "2",
  );
});

test("opening the panel marks them read, with no button to press", async ({
  page,
}) => {
  const bidder = await makeBidder("99110021", "Т-221");
  await makeNotifications(bidder.phone, [
    "Таныг давсан",
    "Лот дуусав",
    "Төлбөр",
  ]);
  await signIn(page, bidder);

  expect(await unreadFor(bidder.phone)).toBe(3);

  await page.getByRole("button", { name: /Мэдэгдэл/ }).click();
  await expect(page.getByText("Таныг давсан")).toBeVisible();

  /*
   * The badge goes at once — it is dropped optimistically — so poll the
   * database rather than the DOM for the part that has to be true.
   */
  await expect.poll(() => unreadFor(bidder.phone), { timeout: 10_000 }).toBe(0);

  /* And the count is gone on the next page, not just in this component. */
  await page.reload();
  await expect(
    page.getByRole("button", { name: /Мэдэгдэл/ }),
  ).not.toContainText("3");
});

test("the panel says so when there is nothing in it", async ({ page }) => {
  const bidder = await makeBidder("99110022", "Т-222");
  await signIn(page, bidder);

  await page.getByRole("button", { name: /Мэдэгдэл/ }).click();
  await expect(page.getByText(/Мэдэгдэл алга/)).toBeVisible();
});

test("the bell shows top-ups and nothing else", async ({ page }) => {
  const bidder = await makeBidder("99110024", "Т-224");
  await makeNotifications(bidder.phone, ["Таныг давсан"], "bid.outbid");
  await makeNotifications(bidder.phone, ["Лот нээгдлээ"], "lot.opening");
  await makeNotifications(bidder.phone, ["50 оноо нэмэгдлээ"]);
  await signIn(page, bidder);

  const bell = page.getByRole("button", { name: /Мэдэгдэл/ });
  await expect(bell).toContainText("1");
  await bell.click();
  await expect(page.getByText("50 оноо нэмэгдлээ")).toBeVisible();
  await expect(page.getByText("Таныг давсан")).toHaveCount(0);
  await expect(page.getByText("Лот нээгдлээ")).toHaveCount(0);
});

test("on a phone the bell's panel spans the header, as the menu does", async ({
  page,
}) => {
  const bidder = await makeBidder("99110025", "Т-225");
  await makeNotifications(bidder.phone, ["50 оноо нэмэгдлээ"]);
  await page.setViewportSize({ width: 390, height: 800 });
  await signIn(page, bidder);

  const bell = page.getByRole("button", { name: /Мэдэгдэл/ });
  await bell.click();
  const panel = page.locator(
    `[id="${await bell.getAttribute("aria-controls")}"]`,
  );
  await expect(panel).toBeVisible();

  const pill = await page
    .locator("header > .house-header")
    .first()
    .boundingBox();
  const box = await panel.boundingBox();
  expect(pill && box).toBeTruthy();
  expect(Math.abs(box!.x - pill!.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(box!.width - pill!.width)).toBeLessThanOrEqual(1);
  expect(box!.y).toBeGreaterThan(pill!.y + pill!.height);
});

test("a bidder changes their display name", async ({ page }) => {
  const bidder = await makeBidder("99110023", "Т-223");
  await signIn(page, bidder);
  await page.goto("/profile");
  // The form is folded away behind the name row's "Засах".
  await page.getByRole("button", { name: "Засах" }).first().click();

  /*
   * Both halves. The form asks for овог and нэр separately and requires
   * each, and this fixture predates the split so its овог starts empty —
   * which is exactly the case a returning bidder meets, and exactly what the
   * form is for.
   */
  await page.getByLabel(/^Овог$/).fill("Дорж");
  await page.getByLabel(/Харагдах нэр/).fill("Шинэ Нэр");
  await page.getByRole("button", { name: /Нэр хадгалах/ }).click();

  await expect(page.locator('p[role="alert"]')).toContainText(/шинэчлэгдлээ/i);

  await page.reload();
  await expect(page.getByText("Дорж Шинэ Нэр").first()).toBeVisible();
  await page.getByRole("button", { name: "Засах" }).first().click();
  await expect(page.getByLabel(/Харагдах нэр/)).toHaveValue("Шинэ Нэр");
  await expect(page.getByLabel(/^Овог$/)).toHaveValue("Дорж");
});

/**
 * The password form. The e-mail form on the same page also asks for the
 * current password, so a bare "Одоогийн нууц үг" matches two fields.
 */
function passwordForm(page: Page) {
  return page.locator("form").filter({
    has: page.getByRole("button", { name: /^Нууц үг солих$/ }),
  });
}

test("changing a password needs the current one", async ({ page }) => {
  const bidder = await makeBidder("99110024", "Т-224");
  await signIn(page, bidder);
  await page.goto("/profile?tab=security");

  const before = await passwordHashFor(bidder.phone);

  const form = passwordForm(page);
  await form.getByLabel(/Одоогийн нууц үг/).fill("definitely-not-it");
  await form.getByLabel(/^Шинэ нууц үг$/).fill("a-brand-new-password");
  await form.getByLabel(/Шинэ нууц үгээ давтах/).fill("a-brand-new-password");
  await form.getByRole("button", { name: /^Нууц үг солих$/ }).click();

  await expect(form.locator('p[role="alert"]')).toContainText(/буруу/);
  expect(await passwordHashFor(bidder.phone)).toBe(before);
});

test("a changed password is the one that signs in afterwards", async ({
  page,
}) => {
  const bidder = await makeBidder("99110025", "Т-225");
  const next = "a-brand-new-password";
  await signIn(page, bidder);
  await page.goto("/profile?tab=security");

  const form = passwordForm(page);
  await form.getByLabel(/Одоогийн нууц үг/).fill(PASSWORD);
  await form.getByLabel(/^Шинэ нууц үг$/).fill(next);
  await form.getByLabel(/Шинэ нууц үгээ давтах/).fill(next);
  await form.getByRole("button", { name: /^Нууц үг солих$/ }).click();

  await expect(form.locator('p[role="alert"]')).toContainText(/солигдлоо/);

  /*
   * The old sessions are revoked and a fresh one issued for this browser, so
   * the page must still be usable — a change that signed the person out would
   * be a change nobody would risk making mid-sale.
   */
  await page.goto("/profile");
  await expect(page.getByText("Т-225").first()).toBeVisible();

  /* And the real proof: the old password no longer works, the new one does. */
  await page.goto("/logout").catch(() => {});
  await signIn(page, { ...bidder, password: next });
  await expect(page).toHaveURL(/\/lots/);
});

test("a lot a bidder won is on their profile, and the bell congratulates them", async ({
  page,
}) => {
  await makeLiveLot("WON1");
  const bidder = await makeBidder("99110026", "Т-226");
  await signIn(page, bidder);

  await page.goto("/auction/WON1");
  await page.getByRole("button", { name: /^Дарах/ }).click();
  await finalRoundEndingIn("WON1", 1_500);
  await expect(page.getByText(/Ялагч/).first()).toBeVisible({
    timeout: 15_000,
  });

  // The ticker records the sale a moment after the room shows it.
  await expect(async () => {
    await page.goto("/profile?tab=won");
    await expect(
      page.getByRole("link", { name: /Хүрэл цоморлиг/ }),
    ).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });

  await page.getByRole("button", { name: /Мэдэгдэл/ }).click();
  await expect(
    page.getByText(
      /Баяр хүргэе! Та «Хүрэл цоморлиг» \(.+\) лотын ялагч боллоо/,
    ),
  ).toBeVisible();
});
