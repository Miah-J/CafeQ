import type { Role } from "./cafeteria";
import { expect, test } from "./fixtures";

const ADMIN_PAGES = [
  "/admin",
  "/admin/menus",
  "/admin/orders",
  "/admin/analytics",
  "/admin/loyalty",
  "/admin/staff",
];

/** Where each role ends up, and the staff pages that are closed to it. */
const CLOSED: Array<{ role: Role; home: string; pages: string[] }> = [
  { role: "Student", home: "/menu", pages: ["/kitchen", "/server", "/cashier", ...ADMIN_PAGES] },
  { role: "Cashier", home: "/cashier", pages: ["/kitchen", "/server", ...ADMIN_PAGES] },
  { role: "KitchenStaff", home: "/kitchen", pages: ["/server", "/cashier", ...ADMIN_PAGES] },
  { role: "ServingStaff", home: "/server", pages: ["/cashier", ...ADMIN_PAGES] },
];

for (const { role, home, pages } of CLOSED) {
  test(`staff pages closed to the role ${role} lead back to ${home}`, async ({
    cafeteria,
    open,
  }) => {
    const page = await open(await cafeteria.person(role), home);
    for (const path of pages) {
      await test.step(path, async () => {
        await page.goto(path);
        await expect(page).toHaveURL(home);
      });
    }
  });
}

test("a visitor who isn't signed in is asked to sign in", async ({ page }) => {
  for (const path of ["/kitchen", "/server", "/cashier", "/order", "/ticket", ...ADMIN_PAGES]) {
    await test.step(path, async () => {
      await page.goto(path);
      await expect(page).toHaveURL("/login");
    });
  }
});
