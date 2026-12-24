import { Cafeteria } from "./cafeteria";

/** Opens the menu that every test adds its own dishes to. */
export default async function globalSetup() {
  const cafeteria = new Cafeteria();
  try {
    await cafeteria.openMenu();
  } finally {
    await cafeteria.close();
  }
}
