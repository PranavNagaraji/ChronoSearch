import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openApp } from "./mockApi";

test.describe("small screens", () => {
  test("opens the library in a drawer and closes it with Escape", async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole("complementary", { name: "Library" })).toBeHidden();

    await page.getByRole("button", { name: "Library" }).click();
    const drawer = page.getByRole("dialog", { name: "Library" });
    await expect(drawer.getByRole("heading", { name: "Remote Work Policy" })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  });

  test("opens the evidence drawer from a citation", async ({ page }) => {
    await openApp(page);
    await page.getByLabel("Exact date").fill("2025-06-01");
    await page.getByLabel("Question").fill("What was the annual equipment allowance?");
    await page.getByRole("button", { name: "Ask" }).click();

    await page.getByRole("main").getByRole("button", { name: /^Source 1/ }).first().click();
    const drawer = page.getByRole("dialog", { name: "Evidence" });
    await expect(drawer).toBeVisible();
    await expect(drawer.locator("#passage-1")).toHaveAttribute("aria-current", "true");

    await drawer.getByRole("button", { name: "Close" }).click();
    await expect(drawer).toBeHidden();
  });

  test("has no WCAG 2.2 AA violations with a drawer open", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Library" }).click();
    await expect(page.getByRole("dialog", { name: "Library" })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});
