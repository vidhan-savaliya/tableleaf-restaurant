import { configuredUrl, connect, migrate, hash, type Database } from "./db.ts";
import { randomBytes } from "node:crypto";
import { writeFile, mkdir } from "node:fs/promises";

const dishes = [
  [
    "Butter Chicken",
    1,
    395,
    false,
    "Tandoor-roasted chicken in a velvety tomato and fenugreek gravy.",
    "Milk, cashew",
  ],
  [
    "Paneer Tikka",
    0,
    295,
    true,
    "Charred cottage cheese, peppers and onions with fresh mint chutney.",
    "Milk",
  ],
  [
    "Lamb Biryani",
    2,
    465,
    false,
    "Slow-cooked lamb layered with saffron rice, mint and crisp onions.",
    "Milk",
  ],
  [
    "Punjabi Samosa",
    0,
    145,
    true,
    "Crisp pastry filled with spiced potatoes and green peas.",
    "Wheat",
  ],
  [
    "Tandoori Chicken",
    0,
    345,
    false,
    "Smoky chicken marinated in yoghurt, chilli and warming spices.",
    "Milk",
  ],
  [
    "Dal Makhani",
    1,
    275,
    true,
    "Black lentils simmered overnight and finished with butter and cream.",
    "Milk",
  ],
  [
    "Garlic Naan",
    3,
    95,
    true,
    "Soft tandoor bread brushed with garlic butter and coriander.",
    "Milk, wheat",
  ],
  [
    "Jeera Rice",
    2,
    175,
    true,
    "Fragrant basmati rice tempered with cumin and ghee.",
    "Milk",
  ],
  [
    "Paneer Butter Masala",
    1,
    335,
    true,
    "Soft paneer in a creamy tomato and cashew sauce.",
    "Milk, cashew",
  ],
  [
    "Gulab Jamun",
    4,
    135,
    true,
    "Warm milk dumplings in cardamom syrup with pistachios.",
    "Milk, wheat, pistachio",
  ],
  [
    "Mango Lassi",
    5,
    155,
    true,
    "Chilled mango and yoghurt blended with a hint of cardamom.",
    "Milk, pistachio",
  ],
  [
    "Mint Lime Soda",
    5,
    115,
    true,
    "Fresh lime, crushed mint and sparkling water over ice.",
    "",
  ],
] as const;
export async function provision(
  db: Database,
  slug: string,
  name: string,
  email: string,
  password: string,
  chef?: string,
) {
  return db.tx(async (q) => {
    const [r] = await q(
      "insert into restaurants(slug,name) values ($1,$2) returning id",
      [slug, name],
    );
    const id = r.id;
    await q("insert into agent_configurations(restaurant_id) values($1)", [id]);
    await q(
      "insert into members(restaurant_id,name,email,password_hash,role) values($1,'Owner',$2,$3,'owner')",
      [id, email.toLowerCase(), await hash(password)],
    );
    if (chef) {
      await q(
        "insert into members(restaurant_id,name,email,password_hash,role) values($1,'Chef','chef@saffron.test',$2,'chef')",
        [id, await hash(chef)],
      );
      await q(
        "update restaurants set address='Koregaon Park, Pune' where id=$1",
        [id],
      );
      const cats = [];
      for (const [i, title] of [
        "Starters",
        "Mains",
        "Biryani & Rice",
        "Breads",
        "Desserts",
        "Drinks",
      ].entries()) {
        const [c] = await q(
          "insert into categories(restaurant_id,name,position) values ($1,$2,$3) returning id",
          [id, title, i],
        );
        cats.push(c.id);
      }
      for (const [
        i,
        [dish, cat, price, veg, desc, allergens],
      ] of dishes.entries()) {
        await q(
          "insert into menu_items(restaurant_id,name,category_id,price,veg,description,allergens,position,photo,featured,options) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
          [
            id,
            dish,
            cats[cat],
            price * 100,
            veg,
            desc,
            allergens,
            i,
            String(i),
            i < 3,
            [0, 1, 2, 4, 8].includes(i) ? ["Medium", "Mild", "Hot"] : [],
          ],
        );
      }
      for (const n of [4, 1, 2, 3, 5, 6])
        await q(
          "insert into dining_tables(restaurant_id,label) values($1,$2)",
          [id, "Table " + n],
        );
    }
    return id;
  });
}
export async function demo(db: Database) {
  if ((await db.query("select id from restaurants limit 1")).length) return;
  const password = () => randomBytes(12).toString("base64url");
  const owner = password(),
    chef = password();
  await mkdir(".local", { recursive: true });
  await writeFile(
    ".local/access.txt",
    [
      "Restaurant: saffron",
      "Owner: owner@saffron.test   " + owner,
      "Chef: chef@saffron.test   " + chef,
    ].join("\n"),
    { mode: 0o600, flag: "wx" },
  );
  await provision(db, "saffron", "Saffron", "owner@saffron.test", owner, chef);
}
if (import.meta.main) {
  const db = await connect(configuredUrl());
  try {
    await migrate(db);
    const {
      RESTAURANT_SLUG: slug,
      RESTAURANT_NAME: name,
      OWNER_EMAIL: email,
      OWNER_PASSWORD: password,
    } = process.env;
    if (slug && name && email && password) {
      if (
        !/^[a-z0-9-]{2,50}$/.test(slug) ||
        !email.includes("@") ||
        password.length < 12
      )
        throw Error(
          "Check restaurant slug, email and password (12+ characters)",
        );
      await provision(db, slug, name, email, password);
      console.log("Created restaurant", slug);
    } else if (!configuredUrl()) await demo(db);
  } finally {
    await db.close();
  }
}
