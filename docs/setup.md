# Tableleaf setup and operations

[Back to the project overview](../README.md)

The links in this guide point to your local instance. For a hosted installation, use your deployment’s HTTPS address with the same paths.

Open [the Tableleaf homepage](http://127.0.0.1:3000/), [restaurant registration](http://127.0.0.1:3000/register), [the platform dashboard](http://127.0.0.1:3000/owner), [the Saffron menu](http://127.0.0.1:3000/r/saffron) or [Saffron staff sign-in](http://127.0.0.1:3000/r/saffron/staff). The first demo start writes random local staff credentials to `.local/access.txt`. Use separate browser profiles or a private window when testing two restaurant staff roles simultaneously. Customer access needs no account.

## Restaurant registration and platform review

1. On a configured PostgreSQL installation, run `npm run platform:setup` to migrate and create the single platform login once. The initial credentials are in `.local/platform-access.txt`. The embedded demo creates its own account in `.local/demo-platform-access.txt` at startup. Keep these files private. They contain initial passwords only and do not update after password resets.
2. Register a restaurant at `/register` with a unique menu address and owner credentials. The menu and restaurant dashboard stay private pending approval. Save the address and use [restaurant sign-in](http://127.0.0.1:3000/staff) to check the decision.
3. At `/owner`, review the contact details and approve or reject each application. Rejection requires a reason and can be reopened. Approved restaurants have separate dashboards at `/r/<slug>/staff` and menus at `/r/<slug>`. New restaurants start with empty menus and tables. Existing active restaurants remain approved.
4. Select **Dashboard**, **Orders** or **Details & access** to manage a live restaurant using the platform session. **History** shows all orders in pages and the 15 most recent platform actions. **Edit access** updates a team member’s role or tasks and ends that member’s sessions. The platform owner can also disable or enable the local owner.
5. **Suspend** hides the menu, ends restaurant sessions and stops any temporary guest link. **Restore** allows new sign-ins. Orders and history are retained. These controls apply to the selected restaurant only.

## Email password recovery

Configure delivery in the API server's private environment. Use `.env` for local development and the service's **Environment** settings on Render. Keep secrets out of the frontend and Git.

1. On [Render Free](https://render.com/docs/free#other-limitations), standard SMTP ports are blocked. Choose one HTTPS provider and leave the other provider's fields empty.
   - **[Mailjet Free](https://www.mailjet.com/pricing/)** supports the HTTPS Send API. [Verify a sender](https://documentation.mailjet.com/hc/en-us/articles/360042759253-How-to-add-a-sender-address) and set `MAILJET_FROM` to that email address. Set `MAILJET_API_KEY` and `MAILJET_SECRET_KEY` to the [key pair](https://documentation.mailjet.com/hc/en-us/articles/360043225693-What-is-an-API-key) for that sender. Tableleaf disables open and click tracking on Mailjet reset emails.
   - **[Brevo](https://developers.brevo.com/docs/send-a-transactional-email)** uses `BREVO_API_KEY` and a verified sender in `BREVO_FROM`. Enable transactional sending.
   - **SMTP** works on hosts that allow it. Leave both HTTPS providers blank and set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM`.
2. Set the private recovery inboxes below for the built-in accounts. Keep the sign-in names unchanged. Each inbox must be controlled by its account holder. Accounts registered with real email addresses receive resets at their sign-in address.
3. Use `npm run mail:verify` to check local credentials without sending email. Mailjet uses [sandbox mode](https://dev.mailjet.com/docs/email-api/send-api-v31/sandbox.mode). Brevo checks the sender's active status. The command also reads an optional ignored `.env.mail` file for checking deployment values. These files are never uploaded automatically.
4. On the hosted API, set `PUBLIC_URL` to the frontend HTTPS origin and restart or redeploy after changing settings. Choose **Forgot password?** on the appropriate sign-in page and enter the sign-in email. Confirm delivery in the recipient inbox or the provider's transactional logs.

| Sign-in email | Recovery inbox setting |
| --- | --- |
| `owner@tableleaf.test` | `PLATFORM_RECOVERY_EMAIL` |
| `owner@saffron.test` | `SAFFRON_OWNER_RECOVERY_EMAIL` |
| `chef@saffron.test` | `SAFFRON_CHEF_RECOVERY_EMAIL` |

Each link works once within 30 minutes. A new request after one minute replaces the previous link. Changing a password ends active sessions for that account. Sign in again with the new password. Restaurant approval and account access rules still apply.

## Run locally

Use Node.js 24. On a fresh checkout, run these commands from the project folder. On Windows, use `npm.cmd` if PowerShell blocks `npm`.

```powershell
npm ci
npm run dev
```

This builds the client and serves it through Express at [localhost](http://127.0.0.1:3000/). Restart after editing. For a type-checked build use `npm run build`, followed by `npm start`. Stop a foreground server with Ctrl+C. Only run one process against the same embedded database. The default database is persistent embedded PostgreSQL through PGlite in `.local/pgdata`. Keep the entire `.local` directory private. A demo backup is a copy of that directory with the app stopped.

## Try it in order

1. Open the Saffron menu, select a dish and option, add notes and place an order. Use pickup or a table code from **Tables & QR**. Menu prices are in INR. The backend stores amounts in paise and checks the current item, price, options and table before accepting the order.
2. Sign in as chef. Accept the ticket, start preparation, then mark it ready. **My orders** polls every four seconds. The kitchen polls every five seconds.
3. Sign in as owner. **Orders** lets you mark it served. **Overview** shows served sales for orders created today. Payment collection, taxes and settlement are outside this demo.
4. Use **Menu** to manage categories, availability, prices, allergens, choices and specials. The first available featured dish is the banner. **Tables & QR** creates, disables and rotates table codes. **Staff & settings** grants tasks or disables a team member. Only owners can configure the assistant.
5. Request a reservation from the customer page. Seats are counted per half-hour slot, including pending requests. The owner or assigned staff confirms or cancels and contacts the guest manually. Default hours use Asia/Kolkata. No automated SMS or email is sent.
6. Open the chat bubble. Try “Add two mild butter chicken and one garlic naan” or “दो गार्लिक नान चाहिए”. Voice and taps share one cart in the current tab. Choose **View cart**, review the quantities, options and notes, then press **Place order**. Only that button submits a ticket. At a QR table the order goes to that table. From the public menu, enter a name and phone for pickup. Use **My orders** to follow the chef’s progress.
7. In **Chatbot & voice**, change the greeting, approved information, contact, supported topics, hours or booking limits. Refresh the menu for a new greeting. The backend checks current settings each turn. The assistant uses explicit server-side actions with no web search or general AI model. It does not offer free-form conversation. The owner sees recent outcomes and callback requests.

## Dish photos and table setup

Sign in as the restaurant owner. Under **Menu → + Dish**, select **Upload photo** to preview a JPG, PNG or WebP file up to 10 MB. Save the dish to publish it. Use **Edit** to replace or remove the photo. The restaurant logo and preset photos are still available. The browser resizes the photo to a maximum of 1200 pixels on its longest side. The server stores a WebP copy in `dish_photos` with the dish in one transaction. Run database migration `007_dish_photos.sql` through the existing migration command before using uploads on an existing deployment.

Under **Tables & QR**, enter a number from 1 to 200 and choose **Generate QR codes**. Entering 10 creates any missing labels from Table 1 through Table 10. Existing links, custom table labels and inactive tables stay unchanged. A lower number does not remove tables. Use **Edit** to disable a table or **Single table** to add a custom label. Choose **Download QR** on a card or **Print table cards** for the active set. Use a permanent public HTTPS address before printing for long-term use.

## Table verification and hosting

### Dine-in checkout and staff access

The public cart offers **Dine in** or **Pickup**. Scanning an active QR preselects the table. Selecting a different table or choosing one manually requires its six-digit code. Owners and restaurant admins can find codes in **Tables & QR**. **Replace QR** invalidates the previous link and changes the code. Codes and QR links demonstrate possession of a table credential. They cannot prove physical presence. Keep them at their tables and rotate them if shared outside the restaurant.

The owner creates separate logins in **Staff & settings → Member → Restaurant admin**. Admins manage tables, orders and reservations. **Dish availability** lets admins and chefs mark dishes sold out or available. Only the restaurant owner can edit dishes, prices and categories. Customer menus check availability every ten seconds and when the window regains focus. Checkout rechecks each dish. Existing tickets stay in the kitchen. Staff can sign in through /r/saffron/staff with their own credentials. Verified dine-in orders go straight to the kitchen. The chef queue polls every five seconds while open.

### Printed QR codes and phone access

Every active table has its own persistent link at `/r/<slug>?table=<token>`. The URL opens that restaurant and selects the verified table. Codes survive restarts and menu edits as long as the address stays the same. A restaurant owner can remove a table, which revokes its QR and manual code while retaining existing tickets and order history. Reusing the label creates a new credential. To pause orders temporarily, edit the table and turn off **Active** instead. Upgrading an existing database requires migration 008. Replace any cards from the old eight-hour sharing mode.

**On restaurant Wi-Fi**

1. Keep `HOST=127.0.0.1` and leave `PUBLIC_URL` unset. Set `GUEST_ADDRESS` to the server computer’s private IPv4 address and reserve that address on the router. The default guest port is 3001. Restart the app after configuration. Every time the server starts, it starts the guest listener on that interface. If the address is unavailable, the dashboard warns that phone access is offline.
2. Connect a phone to the same Wi-Fi and scan a card. The dashboard also provides a general menu link for each restaurant. Orders placed through the general link need a six-digit table code. Check connectivity on a guest phone before printing the full set. Wi-Fi client isolation or the host firewall can block connections. The app does not change those settings.
3. The Wi-Fi listener allows dine-in ordering, menu viewing and order tracking for active restaurants. Dashboard access stays on this computer. The guest connection uses unencrypted HTTP, so use a trusted network. Keep the computer awake with the server running. To turn off Wi-Fi access, remove `GUEST_ADDRESS` and restart the server.

### Public HTTPS access

Deploy this Node.js 24 app with PostgreSQL to a public HTTPS host. A host that sleeps when idle may delay the first menu request. Build with `npm ci && npm run build` and start with `npm start`. Set `HOST` and `PORT` for the host's internal web service. Set `PUBLIC_URL` to the stable HTTPS origin, for example `https://menu.example.com`, with no path. Inject database and mail secrets through the host's private environment. Use the same origin when configuring the local dashboard if it also prints cards. This setting takes precedence over Wi-Fi. Setting it alone does not publish the app. Test the menu on mobile data before printing. Moving from Wi-Fi to an HTTPS address requires one reprint.

For a split deployment, [render.yaml](../render.yaml) describes the API service and [vercel.ts](../vercel.ts) routes the frontend’s API requests to Render. Set `PUBLIC_URL` on Render to the stable frontend origin. Set `RENDER_API_ORIGIN` on Vercel to the HTTPS address of the Render service, without a path. Test `/health`, a restaurant menu and a table link through the frontend domain before printing.

### Standalone PostgreSQL

To connect a separate PostgreSQL database, copy `.env.example` to `.env`. Set `DATABASE_URL` to a private server connection string, then supply `RESTAURANT_SLUG`, `RESTAURANT_NAME`, `OWNER_EMAIL` and `OWNER_PASSWORD` (12 or more characters). Run `npm run setup` once, then remove the bootstrap email and password from the environment. Use `npm run setup` without those credentials for later migrations. Add another restaurant by supplying its own slug and owner credentials. No hosted accounts are created automatically.

Use a dedicated database and schema owner with no browser grants. Use a separate runtime login with only the table grants and row-level security policies needed by the app. Keep schema migrations and account setup under a separate privileged login. The server checks restaurant scope and permissions on protected requests. Never distribute that database connection string. Plan a least-privilege deployment review before launch. For a hosted service, configure encrypted database backups and test restores in an isolated environment. Monitor `GET /health`, error logs and disk usage. Configure trusted proxy handling and appropriate rate limits for your network, set data retention for orders, callback numbers and abandoned drafts, and test the staff and voice workflows before accepting real customers.

## Voice conversations

Select **English** or **हिन्दी**, then **Start voice chat**. The assistant listens after each reply. Press **Interrupt** to speak over a reply, press the square stop button to pause, or type in the same conversation. The gear controls voice, speed and recognition. Browser voices vary by device. If no Hindi voice is installed, the app can display Hindi and speak the English equivalent. Some Hindi and Hinglish phrases are supported. This is a guided assistant for the restaurant's menu and bookings.

- Say “book a table for four tomorrow at seven thirty PM” or “कल शाम साढ़े सात बजे चार लोगों के लिए टेबल बुक करो”. Give the remaining details. Change the time or name before confirming. Reservations are requests pending restaurant approval.
- Ask for vegetarian dishes, menu prices or opening hours. For an order, say a dish and quantity. Use “remove the garlic naan”, “make that three” or “review cart”. Voice orders require checkout in the cart. Use “cancel” to clear an unfinished conversation. The cart stays intact.
- Browser mode uses the device's speech service, which may process audio online. Interim captions depend on that service. Use HTTPS or localhost for microphone access. With permission denied, enable it in the browser and operating system or continue by typing.
- Auto can fall back to **Local Whisper** on this computer when browser recognition fails. The local mode requires Python, faster-whisper 1.2.1, NumPy and a cached Systran faster-whisper-small model. It never downloads a model at runtime. The browser sends a short in-memory mono 16 kHz clip to the loopback server after each utterance. The app does not store recordings. The first local turn can take longer as the model loads. Public deployments use browser speech.
- To test the optional local recognition pipeline, use `node tests/microphone.mjs path/to/test.wav` with a synthetic WAV that says “Please book a table for four people tomorrow at seven thirty PM.” Chrome uses the file as a fake microphone against an isolated test database.

## Supabase sample dataset

The configured project can also use the [Supabase transaction pooler](https://supabase.com/docs/guides/database/connecting-to-postgres) when the session port is unavailable. Set `SUPABASE_POOL_MODE=transaction` in the private environment file. This keeps the same project and credentials and selects port 6543. The adapter sets the private schema locally in every transaction. Remove that setting and restart to use the original session connection.

1. In the project's [Connect panel](https://supabase.com/docs/guides/database/connecting-to-postgres), use the session pooler on port 5432. Set SUPABASE_URL_PG in the private .env file with the username, host and database, leaving the password out of the URL. Keep sslmode=verify-full. Set PGPASSWORD separately to the original password in quotes. Leave DATABASE_URL unset.
2. Run `npm run supabase:seed`. This creates the private saffron_app schema and applies the migrations, six categories, 12 dishes, six tables, owner and chef accounts, and chatbot settings in a single transaction. The import leaves public tables untouched. If the sample already exists, re-running skips creating it and preserves edits. No customer history or personal data is copied from the demo.
3. Check the verification counts and select the saffron_app schema in the Supabase Table Editor. The sample staff credentials are generated in `.local/supabase-access.txt`. Keep them private and replace demo accounts before public deployment.
4. Run `npm run platform:setup`, then restart the app with `npm start`. Use the table links in the restaurant dashboard to test dine-in orders. The homepage describes Tableleaf and links to registration. Guest ordering stays on each restaurant’s own link. With the password left empty and no DATABASE_URL, the local demo runs instead.

## Code and verification

The menu, availability list and dashboard each load in one SQL statement. Concurrent requests for an identical public menu or availability list share a pending read within the server process. Completed results are discarded. Table-specific requests and staff sessions stay separate. Browser tabs refresh their visible dashboard section and order queue, and pause polling while hidden. The web build generates WebP copies of the original photos and the server caches versioned assets.

Run `npm run platform:setup` after updating an existing hosted installation to apply the indexes for order history, daily totals and session cleanup. The local concurrency test in `tests/pages.test.ts` checks 32 overlapping reads across two restaurants, data freshness after an update, and the number of statements used to open a dashboard. This measures a short burst of traffic. Production capacity depends on database resources, traffic mix and latency.

- `apps/platform`, `apps/customer-web`, `apps/owner-dashboard` and `apps/chef-dashboard` share one React build. Vite outputs static files into `dist`. The server serves only those assets.
- `apps/api` implements Express routes, role checks, transaction services and the conversation state machine. `packages/shared` contains TypeScript models and Zod schemas. `packages/database` contains the adapter, setup and migrations.
- Run `npm test` for API tests. They use an isolated in-memory database unless `TEST_DATABASE_URL` points to a **fresh disposable** PostgreSQL database. Run `npm run build` then `npm run test:ui` for isolated Chrome tests. Set `BROWSER=msedge` to use Edge. Screenshots go to `.local`.
- See [the API reference](api.md) and [the sample photo prompts](images.md).
