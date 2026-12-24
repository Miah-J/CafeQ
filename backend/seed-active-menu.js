// Creates today's sample menu and puts it on sale.
//   node seed-active-menu.js          replaces today's menu
//   node seed-active-menu.js --once   leaves today's menu alone if there is one
const { Client } = require('pg');
const requireEnv = require('./load-env');

// The web app has a photo for a dish with exactly one of these names.
const DISHES = [
  {
    name: 'Harvest bowl',
    description: 'Quinoa, roast sweet potato, beetroot, apple, cranberries and lettuce.',
    price: 320,
    dietaryTags: ['Vegan', 'Vegetarian', 'Gluten-Free', 'Dairy-Free'],
    preparedQuantity: 60,
  },
  {
    name: 'Sesame chicken rice',
    description: 'Chicken in a sticky sesame sauce with vegetable fried rice.',
    price: 380,
    dietaryTags: ['Halal', 'Dairy-Free'],
    preparedQuantity: 45,
  },
  {
    name: 'Tomato spaghetti',
    description: 'Spaghetti in tomato sauce with cherry tomatoes and basil.',
    price: 260,
    dietaryTags: ['Vegan', 'Vegetarian', 'Dairy-Free'],
    preparedQuantity: 40,
  },
  {
    name: 'Beetroot salad',
    description: 'Roast beetroot with quinoa and mixed leaves.',
    price: 220,
    dietaryTags: ['Vegetarian', 'Gluten-Free'],
    preparedQuantity: 25,
  },
  {
    name: 'Blueberry bowl',
    description: 'Smoothie bowl with blueberries, kiwi, granola and cocoa nibs.',
    price: 240,
    dietaryTags: ['Vegetarian'],
    preparedQuantity: 12,
  },
];

async function seed(client) {
  // The app's days follow Nairobi time. This locale writes YYYY-MM-DD.
  const today = new Date().toLocaleDateString('en-CA', {
    timeZone: 'Africa/Nairobi',
  });

  const existing = await client.query(
    'SELECT id FROM menus WHERE publish_date = $1',
    [today],
  );
  if (existing.rowCount > 0) {
    if (process.argv.includes('--once')) {
      console.log(`There is already a menu for ${today}, so it was left alone.`);
      return;
    }
    const orders = await client.query(
      `SELECT 1 FROM order_items item JOIN dishes ON dishes.id = item.dish_id
       WHERE dishes.menu_id = $1 LIMIT 1`,
      [existing.rows[0].id],
    );
    if (orders.rowCount > 0) {
      throw new Error(
        `The menu for ${today} already has orders, so it can't be replaced.`,
      );
    }
    await client.query('DELETE FROM menus WHERE id = $1', [existing.rows[0].id]);
  }

  await client.query('UPDATE menus SET is_active = false WHERE is_active');
  const menu = await client.query(
    'INSERT INTO menus (publish_date, is_active) VALUES ($1, true) RETURNING id',
    [today],
  );
  for (const [index, dish] of DISHES.entries()) {
    // The menu lists dishes by creation time, so each is a second apart.
    await client.query(
      `INSERT INTO dishes (menu_id, name, description, price, dietary_tags,
                           prepared_quantity, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() - $7 * interval '1 second')`,
      [
        menu.rows[0].id,
        dish.name,
        dish.description,
        dish.price,
        dish.dietaryTags,
        dish.preparedQuantity,
        DISHES.length - index,
      ],
    );
  }
  // The API counts the portions in Redis itself, the first time it needs them.
  console.log(`Created the menu for ${today} with ${DISHES.length} dishes.`);
}

async function main() {
  const client = new Client({ connectionString: requireEnv('DATABASE_URL') });
  await client.connect();
  try {
    await client.query('BEGIN');
    await seed(client);
    await client.query('COMMIT');
  } finally {
    // Closing the connection undoes anything that wasn't committed.
    await client.end();
  }
}

main().catch((error) => {
  console.error(`Could not create the menu: ${error.message}`);
  process.exitCode = 1;
});
