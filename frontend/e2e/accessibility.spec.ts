import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { DESKTOP, expect, PHONE, test } from "./fixtures";

const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Checks the page as it is now, and lists each problem with its elements. */
async function check(page: Page, name: string) {
  await test.step(`check ${name}`, async () => {
    const { violations } = await new AxeBuilder({ page }).withTags(RULES).analyze();
    const problems = violations.map(({ id, help, nodes }) => ({
      id,
      help,
      elements: nodes.map((node) => `${node.html} ${node.failureSummary ?? ""}`),
    }));
    expect.soft(problems, name).toEqual([]);
  });
}

for (const [size, viewport] of Object.entries({ phone: PHONE, desktop: DESKTOP })) {
  test.describe(`accessibility on a ${size}`, () => {
    test.use({ viewport });

    test("public pages", async ({ page }) => {
      for (const [path, heading] of [
        ["/", /./],
        ["/login", "Sign in"],
        ["/register", /./],
        ["/forgot-password", /./],
        ["/reset-password", /./],
      ] as const) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
        await check(page, path);
      }
    });

    test("student pages", async ({ cafeteria, open }) => {
      const student = await cafeteria.student({ wallet: 500 });
      const dish = await cafeteria.dish({ price: 200, portions: 8 });
      const order = await cafeteria.paidOrder(student, dish);

      const page = await open(student, "/menu");
      await page.getByRole("button", { name: `Add ${dish.name}` }).click();
      await check(page, "menu");
      await page.getByRole("button", { name: "Account" }).click();
      await expect(page.getByRole("link", { name: `Order ${order.code}` })).toBeVisible();
      await check(page, "account");
      await page.getByRole("button", { name: "Close" }).click();
      await page.getByRole("button", { name: "Sort and price" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await check(page, "filter");
      await page.getByRole("button", { name: "Close" }).click();

      await page.getByRole("region", { name: "Your order" }).getByRole("link").click();
      await expect(page.getByRole("button", { name: "Pay KES 200" })).toBeEnabled();
      await check(page, "order");

      await page.goto(`/ticket?order=${order.id}`);
      await expect(page.getByRole("heading", { name: "Paid" })).toBeVisible();
      await check(page, "ticket");
    });

    test("kitchen, counter and till", async ({ cafeteria, open }) => {
      const student = await cafeteria.student({ wallet: 500 });
      const dish = await cafeteria.dish({ price: 200, portions: 8 });
      const order = await cafeteria.paidOrder(student, dish);

      const kitchen = await open(await cafeteria.person("KitchenStaff"), "/kitchen");
      await expect(
        kitchen.getByRole("button", { name: `Done, order ${order.code}` }),
      ).toBeVisible();
      await check(kitchen, "kitchen");
      await kitchen.getByRole("button", { name: "Portions" }).click();
      await expect(kitchen.getByRole("dialog", { name: "Portions" })).toContainText(dish.name);
      await check(kitchen, "portions");

      const counter = await open(await cafeteria.person("ServingStaff"), "/server");
      await counter.getByLabel("Enter the code").fill(order.code);
      await check(counter, "counter");
      await counter.getByRole("button", { name: "Find the order" }).click();
      await expect(counter.getByRole("button", { name: /^Hand over/ })).toBeVisible();
      await check(counter, "counter with an order");

      const till = await open(await cafeteria.person("Cashier"), "/cashier");
      await till
        .getByRole("region", { name: "Dishes" })
        .getByRole("button", { name: dish.name })
        .click();
      await check(till, "till");
    });

    test("admin pages", async ({ cafeteria, open }) => {
      const student = await cafeteria.student({ wallet: 500 });
      const dish = await cafeteria.dish({ price: 200, portions: 8 });
      await cafeteria.paidOrder(student, dish);

      const page = await open(await cafeteria.person("Admin"), "/admin");
      for (const [path, name] of [
        ["/admin", "Overview"],
        ["/admin/menus", "Menus"],
        ["/admin/orders", "Orders"],
        ["/admin/analytics", "Analytics"],
        ["/admin/loyalty", "Loyalty"],
        ["/admin/staff", "Staff"],
      ]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
        await expect(page.getByText(/^(Getting|Adding up|Loading)/)).toHaveCount(0);
        if (name === "Analytics") {
          // The chart library draws the columns itself.
          const revenue = page
            .locator("section")
            .filter({ has: page.getByRole("heading", { name: "Revenue", exact: true }) });
          await expect(revenue.locator(".recharts-bar-rectangle path").first()).toBeVisible();
        }
        await check(page, path);
      }
      await page.goto("/admin/menus");
      await page.getByRole("button", { name: `Edit ${dish.name}` }).click();
      await expect(page.getByRole("dialog", { name: "Edit the dish" })).toBeVisible();
      await check(page, "dish form");
    });
  });
}
