import { expect, test } from "@playwright/test";

/**
 * The entry notice: once per browser, before anything else, and out of the
 * way of the documents it links to. Every other spec starts with it accepted
 * (global-setup.ts); this one starts as a first-time visitor.
 */
test.use({ storageState: { cookies: [], origins: [] } });

test("a first visit is met by the notice, and accepting it is remembered", async ({
  page,
}) => {
  await page.goto("/lots");
  const notice = page.getByRole("dialog", { name: "Оролцохын өмнө" });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(/хариуцлагыг бүрэн хүлээнэ/);

  // Escape is not an answer.
  await page.keyboard.press("Escape");
  await expect(notice).toBeVisible();

  await notice.getByRole("button", { name: /Ойлголоо/ }).click();
  await expect(notice).toHaveCount(0);

  await page.reload();
  await page.goto("/rules");
  await page.goto("/lots");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the documents it links to are readable without it", async ({ page }) => {
  for (const path of ["/terms", "/privacy", "/rules"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  // And it is still owed on the next ordinary page.
  await page.goto("/lots");
  await expect(
    page.getByRole("dialog", { name: "Оролцохын өмнө" }),
  ).toBeVisible();
});
