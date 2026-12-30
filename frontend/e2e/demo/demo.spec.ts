import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { DESKTOP, PHONE } from "../fixtures";

// The API allows 10 demo sign-ins a minute from one address, and these tests
// use 9. The student, kitchen and counter are in the journey.
const OTHER_ROLES = [
  { name: "Cashier", path: "/cashier", heading: "New sale" },
  { name: "Admin", path: "/admin", heading: "Overview" },
];

const notice = (page: Page) => page.getByRole("complementary", { name: "About this demo" });

async function become(page: Page, name: string) {
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(page).not.toHaveURL("/login");
}

/** The code as text. Screen readers get it with spaces between. */
async function codeOn(page: Page): Promise<string> {
  const spoken = page.getByText(/^([A-Z0-9] ){5}[A-Z0-9]$/);
  await expect(spoken).toBeAttached();
  return (await spoken.textContent())!.replaceAll(" ", "");
}

test("roles are one click from the landing page, without a password", async ({ page }) => {
  await page.goto("/");
  await expect(notice(page)).toContainText("Simulated payments, invented people.");
  await page.getByRole("navigation").getByRole("link", { name: "Try the demo" }).click();
  await expect(page).toHaveURL("/login");
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(5);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  for (const { name, path, heading } of OTHER_ROLES) {
    await page.goto("/login");
    const [response] = await Promise.all([
      page.waitForResponse("**/demo/sign-in"),
      become(page, name),
    ]);
    expect(await response.text()).not.toMatch(/password|hash/i);
    await expect(page).toHaveURL(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(notice(page)).toBeVisible();
  }

  // Still signed in as the admin.
  await page.getByRole("link", { name: "Analytics" }).click();
  await expect(page.getByRole("heading", { name: "Revenue", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Staff" }).click();
  await expect(page.getByText("Adding accounts is switched off in the demo.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveCount(0);
});

for (const [size, viewport] of Object.entries({ phone: PHONE, desktop: DESKTOP })) {
  test(`an order goes from student to kitchen to counter on a ${size}`, async ({ browser }) => {
    // A visitor plays every role in one tab.
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.goto("/login");
    await become(page, "Student");
    await page.getByRole("button", { name: "Add Tomato spaghetti" }).click();
    await page.getByRole("region", { name: "Your order" }).getByRole("link").click();
    if (size === "phone") {
      // Without the wallet, M-Pesa pays and the demo approves it.
      await page.getByRole("button", { name: /^Wallet/ }).click();
    }
    await page.getByRole("button", { name: /^Pay KES 260/ }).click();
    if (size === "phone") {
      await expect(page.getByText("The demo approves the payment for you")).toBeVisible();
    }
    await expect(page.getByRole("heading", { name: "Paid" })).toBeVisible();
    const code = await codeOn(page);

    await notice(page).getByRole("link", { name: "Change role" }).click();
    await become(page, "Kitchen");
    const ticket = page.getByRole("listitem").filter({ hasText: code });
    await expect(ticket).toContainText("Tomato spaghetti");
    // The kitchen was busy before this order came in.
    expect(await page.getByRole("button", { name: /done/i }).count()).toBeGreaterThan(3);

    await notice(page).getByRole("link", { name: "Change role" }).click();
    await become(page, "Counter");
    await page.getByLabel("Enter the code").fill(code);
    await page.getByRole("button", { name: "Find the order" }).click();
    await page.getByRole("button", { name: "Hand over 1 Tomato spaghetti" }).click();
    await expect(page.getByText("Handed over")).toBeVisible();

    // The same student again, not a new one.
    await notice(page).getByRole("link", { name: "Change role" }).click();
    await become(page, "Student");
    await page.getByRole("link", { name: "Your ticket" }).click();
    await expect(page.getByRole("heading", { name: "Collected" })).toBeVisible();
    expect(await codeOn(page)).toBe(code);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await context.close();
  });
}

test("pages that ask for personal details lead to the demo", async ({ page }) => {
  for (const path of ["/register", "/forgot-password", "/reset-password"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/login");
    await expect(page.getByRole("heading", { name: "Try the demo" })).toBeVisible();
  }
});

test("a visitor who arrives while the API is asleep is signed in once it wakes", async ({ page }) => {
  let asleep = true;
  await page.route("**/health/live", (route) =>
    // Hosts answer with a page of their own while the API starts.
    asleep ? route.fulfill({ contentType: "text/html", body: "Starting" }) : route.continue(),
  );
  let tooEarly = false;
  page.on("request", (request) => {
    if (asleep && request.url().endsWith("/demo/sign-in")) tooEarly = true;
  });

  await page.goto("/login");
  await expect(notice(page).getByRole("status")).toHaveText(/^Waking up/);
  await page.getByRole("button", { name: /^Student/ }).click();
  await expect(page.getByRole("button", { name: /^Student/ })).toBeDisabled();

  asleep = false;
  await expect(page).toHaveURL("/menu");
  await expect(page.getByRole("button", { name: "Add Tomato spaghetti" })).toBeVisible();
  await expect(notice(page).getByRole("status")).toBeEmpty();
  expect(tooEarly).toBe(false);
});
