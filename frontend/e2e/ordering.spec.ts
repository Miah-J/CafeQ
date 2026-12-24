import type { Page } from "@playwright/test";
import { PASSWORD } from "./cafeteria";
import { expect, PHONE, test } from "./fixtures";

/** A collection code as screen readers hear it: "A B C 1 2 3". */
const SPOKEN_CODE = /^([A-Z0-9] ){5}[A-Z0-9]$/;

const notice = (page: Page, text: string | RegExp) =>
  page.getByRole("alert").filter({ hasText: text });

/** The line of one dish, on the menu or in the order. */
const line = (page: Page, dish: { name: string }) =>
  page.getByRole("listitem").filter({ hasText: dish.name });

test.use({ viewport: PHONE });

test("a student signs in, pays from the wallet and by M-Pesa, and gets a code", async ({
  page,
  cafeteria,
}) => {
  const student = await cafeteria.student({ wallet: 150 });
  const dish = await cafeteria.dish({ price: 320, portions: 20 });

  await page.goto("/login");
  await page.getByLabel("Email").fill(student.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/menu");

  await page.getByRole("button", { name: `Add ${dish.name}` }).click();
  await page.getByRole("region", { name: "Your order" }).getByRole("link").click();

  await expect(page.getByRole("heading", { name: "Your order" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Wallet, KES 150" })).toBeVisible();
  await expect(page.getByText("M-Pesa, KES 170.")).toBeVisible();
  await page.getByRole("button", { name: "Pay KES 320 Wallet and M-Pesa" }).click();

  await expect(page.getByRole("heading", { name: "Approve it on your phone" })).toBeVisible();
  await expect(page.getByText(SPOKEN_CODE)).toHaveCount(0);

  await expect(page.getByRole("heading", { name: "Paid" })).toBeVisible();
  await expect(page.getByText(SPOKEN_CODE)).toBeAttached();
  await expect(line(page, dish)).toContainText("KES 320");
  expect(await cafeteria.walletOf(student)).toBe(0);
});

test("a declined payment is explained, undone and can be tried again", async ({
  cafeteria,
  open,
}) => {
  const student = await cafeteria.student({ wallet: 100 });
  const dish = await cafeteria.dish({ price: 250, portions: 5 });
  const someoneElse = await open(null, "/menu");
  await expect(line(someoneElse, dish)).toContainText("Only 5 left");

  const page = await open(student, "/menu");
  await page.getByRole("button", { name: `Add ${dish.name}` }).click();
  await page.getByRole("region", { name: "Your order" }).getByRole("link").click();

  await page.route(
    "**/payments/pay",
    async (route) => {
      // The order exists but isn't paid, so its portion is being held.
      await expect(line(someoneElse, dish)).toContainText("Only 4 left");
      const response = await route.fetch();
      const { orderId } = route.request().postDataJSON() as { orderId: string };
      await cafeteria.declinePayment(orderId);
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Pay KES 250" }).click();

  await expect(page.getByRole("heading", { name: "Payment didn't go through" })).toBeVisible();
  await expect(page.getByText("Anything taken from your wallet is back there.")).toBeVisible();
  await expect(page.getByText(SPOKEN_CODE)).toHaveCount(0);
  await expect(line(someoneElse, dish)).toContainText("Only 5 left");
  expect(await cafeteria.walletOf(student)).toBe(100);

  await page.getByRole("link", { name: "Try again" }).click();
  await page.getByRole("button", { name: "Pay KES 250" }).click();
  await expect(page.getByRole("heading", { name: "Paid" })).toBeVisible();
  await expect(page.getByText(SPOKEN_CODE)).toBeAttached();
});

test("two students race for the last portion and only one pays", async ({ cafeteria, open }) => {
  const dish = await cafeteria.dish({ price: 200, portions: 1 });
  const students = await Promise.all([
    cafeteria.student({ wallet: 500 }),
    cafeteria.student({ wallet: 500 }),
  ]);
  const pages = await Promise.all(students.map((student) => open(student, "/menu")));

  // Both orders are held in the browser until both are sent, so they race.
  let waiting = pages.length;
  let start = () => {};
  const everyoneIsReady = new Promise<void>((resolve) => (start = resolve));
  for (const page of pages) {
    await page.getByRole("button", { name: `Add ${dish.name}` }).click();
    await page.getByRole("region", { name: "Your order" }).getByRole("link").click();
    await expect(page.getByRole("button", { name: "Pay KES 200" })).toBeEnabled();
    await page.route("**/orders", async (route) => {
      if (--waiting === 0) start();
      await everyoneIsReady;
      await route.continue();
    });
  }
  await Promise.all(
    pages.map((page) => page.getByRole("button", { name: "Pay KES 200" }).click()),
  );

  const refused = "Insufficient portions left";
  const won = await Promise.all(
    pages.map((page) =>
      Promise.race([
        page.getByRole("heading", { name: "Paid" }).waitFor().then(() => true),
        notice(page, refused).waitFor().then(() => false),
      ]),
    ),
  );
  expect([...won].sort()).toEqual([false, true]);

  const winner = won.indexOf(true);
  const loser = won.indexOf(false);
  await expect(pages[winner].getByText(SPOKEN_CODE)).toBeAttached();
  expect(await cafeteria.walletOf(students[winner])).toBe(300);

  await expect(pages[loser]).toHaveURL("/order");
  await expect(line(pages[loser], dish)).toContainText("Sold out");
  await expect(pages[loser].getByRole("button", { name: "Pay KES 200" })).toBeDisabled();
  expect(await cafeteria.walletOf(students[loser])).toBe(500);
});

test("a student is told that a dish sold out before they press Pay", async ({
  cafeteria,
  open,
}) => {
  const dish = await cafeteria.dish({ price: 200, portions: 1 });
  const slow = await cafeteria.student({ wallet: 500 });
  const fast = await cafeteria.student({ wallet: 500 });
  const page = await open(slow, "/menu");
  await page.getByRole("button", { name: `Add ${dish.name}` }).click();
  await page.getByRole("region", { name: "Your order" }).getByRole("link").click();
  await expect(page.getByRole("button", { name: "Pay KES 200" })).toBeEnabled();

  await cafeteria.paidOrder(fast, dish);

  await expect(notice(page, "The menu has changed.")).toBeVisible();
  await expect(line(page, dish)).toContainText("Sold out");
  await expect(page.getByRole("button", { name: "Pay KES 200" })).toBeDisabled();
});

test("a new student can open Account before ordering anything", async ({ cafeteria, open }) => {
  const page = await open(await cafeteria.student(), "/menu");

  // Opening it asks twice at once for a points account that isn't there yet.
  await page.getByRole("button", { name: "Account" }).click();

  const account = page.getByRole("dialog", { name: "Account" });
  await expect(account.getByText("Bronze level")).toBeVisible();
  await expect(account.getByRole("alert")).toHaveCount(0);
});
