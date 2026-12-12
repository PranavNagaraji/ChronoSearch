import { expect, test } from "@playwright/test";
import { openApp } from "./mockApi";

const file = {
  name: "travel-2027.md",
  mimeType: "text/markdown",
  buffer: Buffer.from("# Remote work 2027\n\nThe annual equipment allowance is $850."),
};

test.describe("filing and deleting documents", () => {
  test("files a new version and ends the previous one", async ({ page }) => {
    const state = await openApp(page);
    await page.locator('form input[type="file"]').setInputFiles(file);

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "travel-2027.md" })).toBeVisible();
    await dialog.getByLabel("A new version of a filed document").check();
    await expect(dialog.getByLabel("Document", { exact: true })).toHaveValue("remote-work-policy");
    await expect(dialog.getByLabel("Title")).toHaveValue("Remote Work Policy");
    await expect(dialog.getByLabel(/End v2/)).toBeChecked();

    await dialog.getByLabel("In force from").fill("2027-01-01");
    await dialog.getByRole("button", { name: "File document" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText(/Filed “Remote Work Policy” v3 from travel-2027\.md: 3 passages indexed/)).toBeVisible();
    await expect(page.getByText(/v2 now ends 1 Jan 2027/)).toBeVisible();
    expect(state.uploads[0]).toMatchObject({
      documentId: "remote-work-policy",
      validFrom: "2027-01-01",
      closePrevious: "true",
      title: "Remote Work Policy",
    });

    const library = page.getByRole("complementary", { name: "Library" });
    await expect(library.getByText("1 docs · 3 versions")).toBeVisible();
  });

  test("blocks dates that overlap an existing version before sending", async ({ page }) => {
    const state = await openApp(page);
    await page.locator('form input[type="file"]').setInputFiles(file);
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("A new version of a filed document").check();

    // Starts inside v1's period, so ending v2 does not help.
    await dialog.getByLabel("In force from").fill("2025-03-01");
    await expect(dialog.getByText(/Overlaps v1 \(2024-01-01 → 2026-01-01\)/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "File document" })).toBeDisabled();

    await dialog.getByLabel("In force from").fill("2026-06-01");
    await dialog.getByLabel("Until, not including").fill("2026-03-01");
    await expect(dialog.getByText("“Until” must be after “in force from”.")).toBeVisible();

    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    expect(state.uploads).toEqual([]);
  });

  test("deletes a version after confirmation and reports the reopened one", async ({ page }) => {
    const state = await openApp(page);
    let prompt = "";
    page.once("dialog", async (confirm) => {
      prompt = confirm.message();
      await confirm.accept();
    });

    const library = page.getByRole("complementary", { name: "Library" });
    await library.getByRole("button", { name: "Delete Remote Work Policy v2" }).click();

    await expect(page.getByText("Deleted “Remote Work Policy” v2. v1 is in force again with no end date.")).toBeVisible();
    expect(prompt).toContain("remote-work-2026.pdf");
    expect(state.deletes).toEqual(["remote-work-policy/v2"]);
    await expect(library.getByText("1 docs · 1 versions")).toBeVisible();
  });

  test("keeps the version when the deletion is cancelled", async ({ page }) => {
    const state = await openApp(page);
    page.once("dialog", (confirm) => confirm.dismiss());
    await page
      .getByRole("complementary", { name: "Library" })
      .getByRole("button", { name: "Delete Remote Work Policy v1" })
      .click();
    await expect(page.getByText("1 docs · 2 versions")).toBeVisible();
    expect(state.deletes).toEqual([]);
  });

  test("links each stored original file for download", async ({ page }) => {
    await openApp(page);
    const link = page.getByRole("link", { name: "Download remote-work-2026.pdf" });
    await expect(link).toHaveAttribute(
      "href",
      "http://127.0.0.1:4010/api/documents/remote-work-policy/versions/v2/file",
    );
  });
});
