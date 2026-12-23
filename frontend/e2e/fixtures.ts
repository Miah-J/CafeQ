import { test as base, type Page } from "@playwright/test";
import { Cafeteria, type Person } from "./cafeteria";

export { expect } from "@playwright/test";

export const PHONE = { width: 390, height: 844 };
export const DESKTOP = { width: 1280, height: 800 };

interface OpenOptions {
  viewport?: { width: number; height: number };
}

interface TestFixtures {
  /** Opens a page in a browser of its own, signed in unless person is null. */
  open: (person: Person | null, path: string, options?: OpenOptions) => Promise<Page>;
}

export const test = base.extend<TestFixtures, { cafeteria: Cafeteria }>({
  cafeteria: [
    async ({}, provide) => {
      const cafeteria = new Cafeteria();
      await provide(cafeteria);
      await cafeteria.close();
    },
    { scope: "worker" },
  ],

  open: async ({ browser }, provide) => {
    const contexts: Array<{ close: () => Promise<void> }> = [];
    await provide(async (person, path, options) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      if (person) {
        const { token, id, email, fullName, role } = person;
        const session = JSON.stringify({ token, user: { id, email, fullName, role } });
        await context.addInitScript((value) => {
          if (!sessionStorage.getItem("cafeq-session")) {
            sessionStorage.setItem("cafeq-session", value);
          }
        }, session);
      }
      const page = await context.newPage();
      await page.goto(path);
      return page;
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
});
