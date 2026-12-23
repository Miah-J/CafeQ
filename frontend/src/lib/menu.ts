export interface Dish {
  id: string;
  name: string;
  description: string | null;
  price: string | number;
  dietaryTags: string[] | null;
  preparedQuantity: number;
  liveQuantity: number;
  isSoldOut: boolean;
  imageUrl?: string | null;
  createdAt: string;
}

export interface Menu {
  id: string;
  publishDate: string;
  isActive: boolean;
  dishes: Dish[];
}

/** Sent on the /kitchen socket whenever a dish's stock changes. */
export interface DishUpdate {
  dishId: string;
  prepared: number;
  confirmed: number;
  remaining: number;
  soldOut: boolean;
}

export const DIETARY_TAGS = ["Halal", "Vegetarian", "Vegan", "Gluten-Free", "Dairy-Free"];

/** The API marks a dish as low on stock from here down. */
export const LOW_STOCK = 15;

export const soldOut = (dish: Dish) => dish.isSoldOut || dish.liveQuantity <= 0;

export function stockText(dish: Dish): string {
  if (soldOut(dish)) return "Sold out";
  return dish.liveQuantity <= LOW_STOCK
    ? `Only ${dish.liveQuantity} left`
    : `${dish.liveQuantity} left`;
}

export function withUpdate(menu: Menu | null, update: DishUpdate): Menu | null {
  if (!menu) return menu;
  return {
    ...menu,
    dishes: menu.dishes.map((dish) =>
      dish.id === update.dishId
        ? {
            ...dish,
            preparedQuantity: update.prepared,
            liveQuantity: update.remaining,
            isSoldOut: update.soldOut,
          }
        : dish,
    ),
  };
}

/** The API returns dishes in no fixed order, and rows must not jump about. */
export const inOrder = (dishes: Dish[]) =>
  [...dishes].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name),
  );

/** "2026-12-23" is a calendar day, so it is read and shown in UTC. */
export const dayText = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(date).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
