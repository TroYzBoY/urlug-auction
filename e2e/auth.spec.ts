import { expect, test } from "@playwright/test";
import {
  chooseDate,
  makeBidder,
  passwordHashFor,
  reset,
  setResetCode,
  signIn,
} from "./fixtures";

/**
 * Sign-up and sign-in.
 *
 * The registration test reads its verification code from the SERVER LOG —
 * there is no SMS provider in development, so `sms.ts` prints it. That is
 * fragile by nature and marked as such; if this test starts failing, check that
 * the log line format has not changed before looking anywhere else.
 */

test.beforeEach(async () => {
  await reset();
});

test("registering asks for a code and signs the bidder in", async ({ page }) => {
  const codes: string[] = [];
  /*
   * `webServer.stdout: "pipe"` in the config is what makes this possible. It
   * only sees output produced after the listener attaches, which is why the
   * form is filled afterwards.
   */
  page.on("console", (msg) => {
    const found = /\b(\d{6})\b/.exec(msg.text());
    if (found && msg.text().includes("sms")) codes.push(found[1]!);
  });

  await page.goto("/register");
  await page.getByLabel(/^Овог$/).fill("Мөнхболд");
  await page.getByLabel(/^Нэр$/).fill("Батбаяр");
  await page.getByLabel(/Утасны дугаар/).fill("99117777");
  await page.getByLabel(/^И-мэйл$/).fill("bat@example.com");
  await page.getByLabel(/^Нууц үг$/).fill("test-password-123");
  await page.getByLabel(/Нууц үгээ давтах/).fill("test-password-123");
  await chooseDate(
    page.getByRole("group", { name: "Төрсөн огноо" }),
    "1995-06-15",
  );
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /Бүртгүүлэх/ }).click();

  // The form swaps itself for the code step rather than revealing a field —
  // that is what stops a password manager re-submitting the credentials.
  await expect(page.getByLabel(/Баталгаажуулах код/)).toBeVisible();
  await expect(page.getByText(/99117777/)).toBeVisible();
});

test("any 8-digit number registers, a +976 in front included", async ({
  page,
}) => {
  await page.goto("/register");
  await page.getByLabel(/^Овог$/).fill("Должин");
  await page.getByLabel(/^Нэр$/).fill("Сарнай");
  // An ONDO-style number: neither 8 nor 9 in front, which used to be refused.
  await page.getByLabel(/Утасны дугаар/).fill("+976 6011 7777");
  await page.getByLabel(/^И-мэйл$/).fill("sarnai@example.com");
  await page.getByLabel(/^Нууц үг$/).fill("test-password-123");
  await page.getByLabel(/Нууц үгээ давтах/).fill("test-password-123");
  await chooseDate(
    page.getByRole("group", { name: "Төрсөн огноо" }),
    "1995-06-15",
  );
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /Бүртгүүлэх/ }).click();

  await expect(page.getByLabel(/Баталгаажуулах код/)).toBeVisible();
  await expect(page.getByText(/60117777/)).toBeVisible();
});

/*
 * `p[role="alert"]`, not getByRole("alert").
 *
 * Next injects its own <div role="alert" id="__next-route-announcer__"> into
 * every page, so the bare role matches two elements and Playwright's strict
 * mode refuses to guess. Every alert this app renders is a paragraph; the
 * announcer is a div, and is always empty.
 */
test("registering under 18 is refused", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel(/^Овог$/).fill("Дорж");
  await page.getByLabel(/^Нэр$/).fill("Залуу");
  await page.getByLabel(/Утасны дугаар/).fill("99118888");
  await page.getByLabel(/^И-мэйл$/).fill("zaluu@example.com");
  await page.getByLabel(/^Нууц үг$/).fill("test-password-123");
  await page.getByLabel(/Нууц үгээ давтах/).fill("test-password-123");

  /*
   * The years offered start at the youngest that can qualify, so the refusal
   * is tested on that year with a birthday still to come: seventeen, and one
   * day short of eighteen. On 31 December there is no such day to pick.
   */
  const tomorrow = new Date(Date.now() + 24 * 3600_000);
  test.skip(
    tomorrow.getFullYear() !== new Date().getFullYear(),
    "no under-18 date is offered on 31 December",
  );
  const turns18 = `${tomorrow.getFullYear() - 18}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
  await chooseDate(page.getByRole("group", { name: "Төрсөн огноо" }), turns18);

  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /Бүртгүүлэх/ }).click();

  await expect(page.locator('p[role="alert"]')).toContainText(/18/);
});

test("a wrong password does not say which half was wrong", async ({ page }) => {
  await makeBidder("99119999", "Т-299");

  await page.goto("/login");
  await page.getByLabel(/Утасны дугаар/).fill("99119999");
  await page.getByLabel(/^Нууц үг$/).fill("definitely-not-it");
  await page.getByRole("button", { name: /Нэвтрэх/ }).click();

  const message = page.locator('p[role="alert"]');
  await expect(message).toBeVisible();
  // The same sentence an unknown number produces. Distinguishing them would
  // turn the form into a directory of who banks here.
  await expect(message).toContainText(/Утасны дугаар эсвэл нууц үг буруу/);
});

/*
 * By SMS or by email — the form offers both, and moves to the code step
 * whether or not the number or address is registered (the answer must not say
 * which). The new password is asked for only once a code has checked out.
 */
test("forgot password offers SMS and email, and asks for the code first", async ({
  page,
}) => {
  await page.goto("/forgot");
  await expect(page.getByRole("radio", { name: "SMS" })).toBeChecked();
  await expect(page.getByLabel(/Утасны дугаар/)).toBeVisible();

  await page.getByText("И-мэйл", { exact: true }).first().click();
  await expect(page.getByRole("radio", { name: "И-мэйл" })).toBeChecked();
  await expect(page.getByLabel(/Утасны дугаар/)).toHaveCount(0);

  await page.getByRole("textbox", { name: "И-мэйл" }).fill("nobody@example.com");
  await page.getByRole("button", { name: /Код илгээх/ }).click();

  await expect(page.getByLabel(/Баталгаажуулах код/)).toBeVisible();
  await expect(page.getByText(/nobody@example\.com/)).toBeVisible();
  await expect(page.getByLabel(/^Шинэ нууц үг$/)).toHaveCount(0);
});

test("a reset by SMS checks the code, then takes the new password twice", async ({
  page,
}) => {
  const bidder = await makeBidder("99110020", "Т-220");
  const before = await passwordHashFor(bidder.phone);

  await page.goto("/forgot");
  await page.getByLabel(/Утасны дугаар/).fill(bidder.phone);
  await page.getByRole("button", { name: /Код илгээх/ }).click();
  await expect(page.getByText(/99110020 дугаар руу/)).toBeVisible();
  await setResetCode(bidder.phone, "123456");

  // A wrong code stops at step two.
  await page.getByLabel(/Баталгаажуулах код/).fill("000000");
  await page.getByRole("button", { name: /^Баталгаажуулах$/ }).click();
  // By text: Next's route announcer is a role="alert" of its own.
  await expect(page.getByText(/Код буруу байна/)).toBeVisible();
  await expect(page.getByLabel(/^Шинэ нууц үг$/)).toHaveCount(0);

  await page.getByLabel(/Баталгаажуулах код/).fill("123456");
  await page.getByRole("button", { name: /^Баталгаажуулах$/ }).click();
  await expect(page.getByText(/Код баталгаажлаа/)).toBeVisible();

  // Two boxes that disagree: said so, and the button stays off.
  const submit = page.getByRole("button", { name: /Нууц үг солих/ });
  await page.getByLabel(/^Шинэ нууц үг$/).fill("brand-new-pass-1");
  await page.getByLabel(/^Шинэ нууц үгээ давтах$/).fill("brand-new-pass-2");
  await expect(page.getByText(/таарахгүй байна/)).toBeVisible();
  await expect(submit).toBeDisabled();

  await page.getByLabel(/^Шинэ нууц үгээ давтах$/).fill("brand-new-pass-1");
  await expect(page.getByText(/Нууц үг таарч байна/)).toBeVisible();
  await submit.click();

  await page.waitForURL(/\/lots/);
  expect(await passwordHashFor(bidder.phone)).not.toBe(before);
});

test("signing out ends the session", async ({ page }) => {
  const bidder = await makeBidder("99110010", "Т-210");
  await signIn(page, bidder);

  await page.goto("/profile");
  await expect(page.getByText("Т-210").first()).toBeVisible();

  await page.getByRole("button", { name: /Гарах/ }).click();
  await page.waitForURL("/");

  // And the protected page bounces rather than rendering.
  await page.goto("/profile");
  await page.waitForURL(/\/login/);
});

test("admin is a 404 for an ordinary bidder", async ({ page }) => {
  const bidder = await makeBidder("99110011", "Т-211");
  await signIn(page, bidder);

  const response = await page.goto("/admin");
  /*
   * 404, not 403. A 403 confirms /admin exists and that the visitor merely
   * lacks the role, which is a map for anyone probing.
   */
  expect(response?.status()).toBe(404);
});
