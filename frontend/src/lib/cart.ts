import type { Dish } from "./menu";
import { createStore } from "./store";

export interface CartItem {
  id: string;
  name: string;
  price: number;
  imageUrl: string | null;
  quantity: number;
}

export interface Cart {
  items: CartItem[];
  /** Loyalty points to spend, as typed. */
  points: string;
  useWallet: boolean;
  /** The order made from exactly these items, until they change. */
  orderId: string | null;
}

export const emptyCart: Cart = { items: [], points: "", useWallet: true, orderId: null };

export const cart = createStore<Cart>("cafeq-cart", emptyCart);

export const countOf = (items: CartItem[]) =>
  items.reduce((sum, item) => sum + item.quantity, 0);

export const totalOf = (items: CartItem[]) =>
  items.reduce((sum, item) => sum + item.price * item.quantity, 0);

export function setQuantity(
  dish: Pick<Dish, "id" | "name" | "price" | "imageUrl">,
  quantity: number,
) {
  const current = cart.get();
  const line: CartItem = {
    id: dish.id,
    name: dish.name,
    price: Number(dish.price),
    imageUrl: dish.imageUrl ?? null,
    quantity,
  };
  const known = current.items.some((item) => item.id === dish.id);
  const items = known
    ? current.items.map((item) => (item.id === dish.id ? line : item))
    : [...current.items, line];
  cart.set({ ...current, items: items.filter((item) => item.quantity > 0), orderId: null });
}
