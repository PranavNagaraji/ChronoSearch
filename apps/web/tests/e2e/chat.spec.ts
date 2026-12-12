import { expect, test } from "@playwright/test";
import { openApp } from "./mockApi";

test.describe("asking questions", () => {
  test("shows the library, the timeline and the connection status", async ({ page }) => {
    await openApp(page);
    const library = page.getByRole("complementary", { name: "Library" });
    await expect(library.getByRole("heading", { name: "Remote Work Policy" })).toBeVisible();
    await expect(library.getByText("1 docs · 2 versions")).toBeVisible();
    await expect(page.getByText("12 December 2026", { exact: true })).toBeVisible();
    // Today, only v2 is in force.
    await expect(library.getByText("(in force on the selected date)")).toHaveCount(1);
  });

  test("moves the as-of date with the date field and the change buttons", async ({ page }) => {
    await openApp(page);
    await page.getByLabel("Exact date").fill("2025-06-01");
    await expect(page.getByText("1 June 2025", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: /^Next change: 1 January 2026/ }).click();
    await expect(page.getByText("1 January 2026", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "No later change" })).toBeDisabled();

    await page.getByRole("button", { name: /^Previous change: 1 January 2024/ }).click();
    await expect(page.getByText("1 January 2024", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Today" }).click();
    await expect(page.getByText("12 December 2026", { exact: true })).toBeVisible();
  });

  test("moves the as-of date with the keyboard on the timeline slider", async ({ page }) => {
    await openApp(page);
    const slider = page.getByRole("slider", { name: "As of" });
    await slider.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(slider).toHaveAttribute("aria-valuetext", "11 December 2026");
  });

  test("answers with numbered citations and fills the evidence panel", async ({ page }) => {
    const state = await openApp(page);
    await page.getByLabel("Exact date").fill("2025-06-01");
    await page.getByLabel("Question").fill("What was the annual equipment allowance?");
    await page.getByLabel("Question").press("Enter");

    await expect(page.getByRole("heading", { name: "What was the annual equipment allowance?" })).toBeVisible();
    await expect(page.getByText("The annual equipment allowance was $300")).toBeVisible();
    expect(state.asks).toEqual([{ question: "What was the annual equipment allowance?", targetDate: "2025-06-01" }]);

    const marker = page.getByRole("main").getByRole("button", { name: "Source 1: Remote Work Policy, v1" }).first();
    await expect(marker).toBeVisible();
    await expect(page.getByText("1 of 2 passages cited")).toBeVisible();

    const evidence = page.getByRole("complementary", { name: "Evidence" });
    await expect(evidence.getByText("as of 1 June 2025")).toBeVisible();
    await expect(evidence.getByRole("region", { name: "Cited passages" }).getByRole("article")).toHaveCount(1);
    await expect(evidence.getByText("1 more retrieved, not cited")).toBeVisible();
    await expect(evidence.getByText("in force", { exact: true })).toBeVisible();
  });

  test("previews a cited passage on hover and highlights it on click", async ({ page }) => {
    await openApp(page);
    await page.getByLabel("Exact date").fill("2025-06-01");
    await page.getByLabel("Question").fill("What was the annual equipment allowance?");
    await page.getByLabel("Question").press("Enter");

    const marker = page.getByRole("main").getByRole("button", { name: "Source 1: Remote Work Policy, v1" }).first();
    // The badge must be tall enough to hold its digit (a sup with line-height 0 collapses it).
    const box = await marker.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(14);

    await marker.hover();
    await expect(page.getByRole("tooltip").first()).toContainText("The annual equipment allowance is $300.");

    await marker.click();
    await expect(marker).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#passage-1")).toHaveAttribute("aria-current", "true");
  });

  test("says so when no version was in force on the date", async ({ page }) => {
    await openApp(page);
    await page.getByLabel("Exact date").fill("2023-06-01");
    await page.getByLabel("Question").fill("What was the allowance?");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.getByText("Nothing in force on")).toBeVisible();
    await expect(page.getByText("1 June 2023").first()).toBeVisible();
  });

  test("marks a citation number that matches no retrieved passage", async ({ page }) => {
    await openApp(page);
    await page.getByLabel("Exact date").fill("2025-06-01");
    await page.getByLabel("Question").fill("Cite an unknown source");
    await page.getByLabel("Question").press("Enter");
    await expect(page.getByTitle("The answer cites a source number that was not retrieved")).toHaveText("[9]");
  });

  test("reports an API failure as an alert", async ({ page }) => {
    const state = await openApp(page);
    state.failNextAsk = true;
    await page.getByLabel("Question").fill("Anything?");
    await page.getByLabel("Question").press("Enter");
    await expect(page.getByRole("main").getByRole("alert")).toHaveText("Failed to process the question. Please try again.");
  });

  test("keeps the conversation across reloads until it is cleared", async ({ page }) => {
    await openApp(page);
    await page.getByLabel("Question").fill("What is the allowance now?");
    await page.getByLabel("Question").press("Enter");
    await expect(page.getByText("The annual equipment allowance is $600")).toBeVisible();

    await page.reload();
    await expect(page.getByText("The annual equipment allowance is $600")).toBeVisible();

    await page.getByRole("button", { name: "Clear conversation" }).click();
    await expect(page.getByText("Ask what your documents said on a given day.")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Ask what your documents said on a given day.")).toBeVisible();
  });

  test("asks a sample question from the empty state", async ({ page }) => {
    const state = await openApp(page);
    await page.getByRole("button", { name: "What was the annual equipment allowance?" }).click();
    await expect(page.getByText("The annual equipment allowance is $600")).toBeVisible();
    expect(state.asks[0].targetDate).toBe("2026-12-12");
  });
});
