import { expect, PHONE, test } from "./fixtures";

test("the kitchen sees an order, the counter hands it over and the ticket follows", async ({
  cafeteria,
  open,
}) => {
  const student = await cafeteria.student({ wallet: 1000 });
  const first = await cafeteria.dish({ price: 300, portions: 20 });
  const second = await cafeteria.dish({ price: 100, portions: 20 });

  const kitchen = await open(await cafeteria.person("KitchenStaff"), "/kitchen");
  await expect(kitchen.getByRole("heading", { name: /to cook$/ })).toBeVisible();

  // Ordered after the kitchen screen was opened, so it has to arrive by itself.
  const order = await cafeteria.paidOrder(student, first, second);
  const job = kitchen
    .getByRole("listitem")
    .filter({ has: kitchen.getByRole("button", { name: `Done, order ${order.code}` }) });
  await expect(job.getByRole("button", { name: `1 ${first.name}` })).toBeVisible();
  await expect(job.getByRole("button", { name: `1 ${second.name}` })).toBeVisible();

  const ticket = await open(student, `/ticket?order=${order.id}`, { viewport: PHONE });
  await expect(ticket.getByRole("heading", { name: "Paid" })).toBeVisible();

  const counter = await open(await cafeteria.person("ServingStaff"), "/server");
  await counter.getByLabel("Enter the code").fill(order.code.toLowerCase());
  await counter.getByRole("button", { name: "Find the order" }).click();
  await expect(counter.getByText(`${student.fullName}, ${student.studentNumber}`)).toBeVisible();

  await counter.getByRole("button", { name: `Hand over 1 ${first.name}` }).click();
  await expect(counter.getByRole("status")).toHaveText("Partly collected");
  await expect(ticket.getByRole("heading", { name: "Partly collected" })).toBeVisible();
  await expect(job.getByRole("button", { name: `1 ${first.name}` })).toHaveCount(0);

  await counter.getByRole("button", { name: `Hand over 1 ${second.name}` }).click();
  await expect(counter.getByRole("status")).toHaveText("Collected");
  await expect(ticket.getByRole("heading", { name: "Collected", exact: true })).toBeVisible();
  await expect(job).toHaveCount(0);
});

test("the counter is told when no order has the code", async ({ cafeteria, open }) => {
  const counter = await open(await cafeteria.person("ServingStaff"), "/server");
  // Codes are random letters and digits, so this one could exist, once in 2 billion.
  await counter.getByLabel("Enter the code").fill("ZZZZZZ");
  await counter.getByRole("button", { name: "Find the order" }).click();
  await expect(counter.getByRole("alert").filter({ hasText: "ZZZZZZ" })).toBeVisible();
});

test("the till sells for cash from the same stock", async ({ cafeteria, open }) => {
  const dish = await cafeteria.dish({ price: 180, portions: 5 });
  const till = await open(await cafeteria.person("Cashier"), "/cashier");
  const order = till.getByRole("complementary", { name: "Order" });

  await till.getByLabel("Find a dish").fill(dish.name);
  const button = till.getByRole("region", { name: "Dishes" }).getByRole("button", {
    name: dish.name,
  });
  await expect(button).toContainText("Only 5 left");
  await button.click();
  await button.click();
  await order.getByRole("button", { name: "Cash received KES 360" }).click();

  await expect(order.getByRole("status")).toHaveText("Paid");
  await expect(order.getByText(/^([A-Z0-9] ){5}[A-Z0-9]$/)).toBeAttached();
  await expect(order.getByRole("listitem")).toContainText("KES 360");
  await expect(button).toContainText("Only 3 left");

  await order.getByRole("button", { name: "New sale" }).click();
  await expect(order.getByText("Tap a dish to add it.")).toBeVisible();
});
