import type { Role } from "./session";

/** Fixed when the app is built, like the address of the API. */
export const DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

export const DEMO_ROLES: Array<{ id: string; role: Role; name: string; does: string }> = [
  { id: "student", role: "Student", name: "Student", does: "Order lunch and pay for it" },
  { id: "kitchen", role: "KitchenStaff", name: "Kitchen", does: "See what to cook" },
  { id: "counter", role: "ServingStaff", name: "Counter", does: "Hand over orders by code" },
  { id: "cashier", role: "Cashier", name: "Cashier", does: "Sell at the till" },
  { id: "admin", role: "Admin", name: "Admin", does: "Menus, orders and figures" },
];
