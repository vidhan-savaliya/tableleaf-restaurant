# Tableleaf

Tableleaf lets guests scan a table QR code, browse a restaurant’s menu and send an order straight to the kitchen from their phone. Guests can use the menu, type a message or speak in English or Hindi. They can order without creating an account.

[Explore the Saffron menu](https://tableleaf-restaurant-vidhan.vercel.app/r/saffron) · [Visit Tableleaf](https://tableleaf-restaurant-vidhan.vercel.app/) · [Register a restaurant](https://tableleaf-restaurant-vidhan.vercel.app/register) · [Staff sign-in](https://tableleaf-restaurant-vidhan.vercel.app/staff)

[![Saffron menu with Table 4 selected, a butter chicken special, vegetarian filter and dish cards](docs/saffron-menu.png)](https://tableleaf-restaurant-vidhan.vercel.app/r/saffron)

## Try the demo

1. Open the [Saffron menu](https://tableleaf-restaurant-vidhan.vercel.app/r/saffron). The first visit may take a moment while the free server wakes up.
2. Open the chat bubble and try **“Add two garlic naan”** or **“दो गार्लिक नान चाहिए”**. Try **“Make that three”** to change the quantity.
3. Open **View cart** to review the dishes, quantities and total. Tapping a dish, typing and speaking all update the same cart.

**This is a shared personal demo.** Stop at the cart if you’re just exploring. **Place order** sends a ticket to the kitchen. Use the [local demo](#run-locally) to try the full workflow with sample data. Tableleaf does not collect payments.

## From table to kitchen

A printed QR code opens the right restaurant and selects the table. Guests who open the general menu can enter the six-digit code at their table or choose pickup. The server checks the table, prices and availability at checkout. Guests follow progress in **My orders** while the kitchen accepts, prepares and marks the ticket ready.

| Who | What they can do |
| --- | --- |
| Guests | Browse dishes, filter vegetarian options, add notes, track orders and request reservations. |
| Chefs | Manage kitchen tickets and mark dishes sold out or available again. |
| Restaurant admins | Manage orders, reservations and tables, and update dish availability. |
| Restaurant owners | Edit dishes, photos, prices and categories, manage staff permissions and configure the assistant. |
| Platform owner | Review restaurant applications, manage access and review orders across restaurants. |

## Set up a restaurant

1. [Register your restaurant](https://tableleaf-restaurant-vidhan.vercel.app/register) and save its menu address. The platform owner reviews each application before the menu goes live.
2. After approval, [sign in](https://tableleaf-restaurant-vidhan.vercel.app/staff), open **Menu** and add categories, dishes, prices and photos.
3. In **Tables & QR**, enter the number of tables, select **Generate QR codes** and test a card on a phone. Choose **Print table cards** when ready.
4. Add team members in **Staff & settings** and have the kitchen open its order queue.

Printed codes keep working through restarts and menu edits while the public address stays the same. Removing a table or replacing its QR code invalidates the old card. Keep table links and codes at the table.

## Run locally

Install **Node.js 24** and Git, then run these commands in a terminal.

```sh
git clone https://github.com/vidhan-savaliya/tableleaf-restaurant.git
cd tableleaf-restaurant
npm ci
npm run dev
```

Open [the local menu](http://127.0.0.1:3000/r/saffron). A fresh checkout uses embedded PostgreSQL through PGlite and creates a sample Saffron restaurant. No hosted database or API key is required.

| Local sign-in | Generated credentials |
| --- | --- |
| [Restaurant owner and chef](http://127.0.0.1:3000/r/saffron/staff) | `.local/access.txt` |
| [Platform owner](http://127.0.0.1:3000/owner) | `.local/demo-platform-access.txt` |

Keep `.local/` and private environment files out of Git. Use separate browser profiles to try the chef and owner dashboards at the same time. [Configure password reset email](docs/setup.md#email-password-recovery) with the Brevo HTTPS API or SMTP.

## Development

The React and TypeScript frontend uses Vite. Express serves the API and validates requests with Zod. The hosted demo uses Vercel for the frontend, Render for the API and Supabase for PostgreSQL.

| Command | Purpose |
| --- | --- |
| `npm test` | Run API and database tests with an isolated database by default. |
| `npm run build` | Type-check the project and build the frontend. |
| `npm run test:ui` | Run browser tests in Chrome after building. |

[Setup and hosting guide](docs/setup.md) · [API reference](docs/api.md) · [Environment example](.env.example) · [Sample photography](docs/images.md)
