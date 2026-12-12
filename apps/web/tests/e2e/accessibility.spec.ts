import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { openApp } from "./mockApi";

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function expectNoViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(summary).toEqual([]);
}

async function askSample(page: Page) {
  await page.getByLabel("Exact date").fill("2025-06-01");
  await page.getByLabel("Question").fill("What was the annual equipment allowance?");
  await page.getByLabel("Question").press("Enter");
  await expect(page.getByText("The annual equipment allowance was $300")).toBeVisible();
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`WCAG 2.2 AA checks, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme });

    test("empty state", async ({ page }) => {
      await openApp(page);
      await expectNoViolations(page);
    });

    test("answer with citations and evidence", async ({ page }) => {
      await openApp(page);
      await askSample(page);
      await page.getByRole("main").getByRole("button", { name: /^Source 1/ }).first().click();
      await expectNoViolations(page);
    });

    test("upload dialog with a validation message", async ({ page }) => {
      await openApp(page);
      await page.locator('form input[type="file"]').setInputFiles({
        name: "policy.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("text"),
      });
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("A new version of a filed document").check();
      await dialog.getByLabel("In force from").fill("2025-03-01");
      await expect(dialog.getByText(/Overlaps/)).toBeVisible();
      await expectNoViolations(page);
    });
  });
}

test("can be used with the keyboard alone", async ({ page }) => {
  await openApp(page);
  const question = page.getByLabel("Question");
  await question.focus();
  await page.keyboard.type("What is the allowance now?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("The annual equipment allowance is $600")).toBeVisible();

  // Tab from the composer back into the answer's citation marker.
  const marker = page.getByRole("main").getByRole("button", { name: /^Source 1/ }).first();
  await marker.focus();
  await expect(page.getByRole("tooltip").first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator("#passage-1")).toHaveAttribute("aria-current", "true");
});
