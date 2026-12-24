import { randomInt } from "node:crypto";
import { expect, test } from "./fixtures";

test("an admin plans a menu and changes a dish that is on sale", async ({ cafeteria, open }) => {
  const dish = await cafeteria.dish({ price: 150, portions: 30 });
  const admin = await open(await cafeteria.person("Admin"), "/admin/menus");
  const status = (text: string) => admin.getByRole("status").filter({ hasText: text });

  // A day can have only one menu, so each run picks one far away.
  const day = new Date(Date.UTC(2100, 0, 1 + randomInt(100_000)));
  await admin.getByLabel("Day of the new menu").fill(day.toISOString().slice(0, 10));
  await admin.getByRole("button", { name: "Create a menu" }).click();
  await expect(status("The menu is ready for dishes.")).toBeVisible();

  const draft = admin.getByRole("region", {
    name: day.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
  });
  await expect(draft).toContainText("Draft");
  await draft.getByRole("button", { name: "Add a dish" }).click();
  const added = admin.getByRole("dialog", { name: "Add a dish" });
  await added.getByLabel("Name").fill("Githeri");
  await added.getByLabel("Price in KES").fill("90");
  await added.getByLabel("Portions made").fill("40");
  await added.getByRole("button", { name: "Vegan" }).click();
  await added.getByRole("button", { name: "Save" }).click();
  await expect(status("Githeri is saved.")).toBeVisible();
  await expect(draft.getByRole("listitem")).toContainText("KES 90, 40 portions made");

  const menu = await open(null, "/menu");
  const onSale = menu.getByRole("listitem").filter({ hasText: dish.name });
  await expect(onSale).toContainText("KES 150");
  await admin.getByRole("button", { name: `Edit ${dish.name}` }).click();
  const edited = admin.getByRole("dialog", { name: "Edit the dish" });
  await edited.getByLabel("Price in KES").fill("175");
  await edited.getByLabel("Portions made").fill("12");
  await edited.getByRole("button", { name: "Save" }).click();
  await expect(status(`${dish.name} is saved.`)).toBeVisible();
  await expect(onSale).toContainText("KES 175");
  await expect(onSale).toContainText("Only 12 left");
});

test("an admin refunds an order to the student's wallet", async ({ cafeteria, open }) => {
  const student = await cafeteria.student({ wallet: 400 });
  const dish = await cafeteria.dish({ price: 260, portions: 10 });
  const order = await cafeteria.paidOrder(student, dish);
  expect(await cafeteria.walletOf(student)).toBe(140);

  const admin = await open(await cafeteria.person("Admin"), "/admin/orders");
  const name = `order ${order.id.slice(0, 8)}`;
  const row = admin.getByRole("row").filter({ hasText: order.id.slice(0, 8) });
  await expect(row).toContainText("Paid");
  await admin.getByRole("button", { name: `Refund ${name}` }).click();
  await admin.getByRole("button", { name: `Yes, refund ${name}` }).click();

  await expect(
    admin.getByRole("status").filter({ hasText: "1 item refunded. KES 260 went back." }),
  ).toBeVisible();
  await expect(row).toContainText("Refunded");
  expect(await cafeteria.walletOf(student)).toBe(400);

  const ticket = await open(student, `/ticket?order=${order.id}`);
  await expect(ticket.getByRole("heading", { name: "Refunded" })).toBeVisible();
  await ticket.getByRole("link", { name: "Order again" }).click();
  await expect(ticket.getByRole("listitem").filter({ hasText: dish.name })).toContainText(
    "Only 10 left",
  );
});
