import { expect, test } from "@playwright/test";

test("a normal copy has no trace of the demo", async ({ page, request }) => {
  const scripts: string[] = [];
  page.on("response", async (response) => {
    if (response.url().endsWith(".js")) scripts.push(await response.text().catch(() => ""));
  });
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("link", { name: "Try the demo" })).toHaveCount(0);
  await page.goto("/login", { waitUntil: "networkidle" });
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "About this demo" })).toHaveCount(0);
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.join()).not.toContain("demo/sign-in");

  const answer = await request.post("http://localhost:3501/demo/sign-in", {
    data: { role: "admin" },
  });
  expect(answer.status()).toBe(404);
});
