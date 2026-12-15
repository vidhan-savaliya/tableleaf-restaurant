# API reference

Use the prefix `/api/:slug` for all routes in the table. JSON writes require `Content-Type: application/json` and `X-Restaurant: 1`. Sign-in issues a 12-hour HTTP-only session cookie. The application makes same-origin requests. Errors return an HTTP status and an `error` string. The database never receives prices or totals as authoritative input from the client.

| Route | Request and access |
| --- | --- |
| GET /menu | Optional table UUID in the table query parameter. Returns public profile, active table labels and IDs, categories, dishes, greeting, assigned table and enabled channels. |
| POST /orders | Public. Supply request_id UUID, a valid table token or tableId plus six-digit tableCode for dine-in, or fulfillment set to pickup with guest and phone, plus notes and items with id, qty, current price in paise, choice and note. Reuse request_id only for retries. |
| GET /orders/:id | Public tracking by unguessable order UUID. Keep this capability private. No customer phone or name returned. |
| GET /orders?ids=... | Batch tracking for 1–10 comma-separated order UUIDs. Returns matching tickets for this restaurant in the requested order. |
| POST /reservations | Public. Supply request_id, guest, phone, party and slot in YYYY-MM-DDTHH:mm local time. |
| POST /chat | Public. Send message, current cart, optional conversation UUID, language (en-IN or hi-IN) and voice boolean. Returns text, suggestions and optional updated cart or review flag. Only POST /orders creates a kitchen ticket. Reservations require a confirmation turn. |
| POST /login | Staff email and password for the selected restaurant. |
| POST /forgot-password | Send the sign-in email. Returns 202 for both matching and unknown accounts, or 503 when email delivery or a required demo inbox is unconfigured. A 202 response does not confirm delivery. |
| POST /reset-password | Send the one-time token and a new 12–128 character password. Ends this account’s sessions. |
| GET /availability | IDs of currently available dishes for the customer menu. |
| GET /manage | Signed-in staff. The server returns only the sections granted to their role. Optional `section` from 0 to 6 requests an update for the visible dashboard tab and the order queue. Omitted fields are unchanged. |
| POST /manage/numbered-tables | Restaurant owner. Supply count from 1 to 200 to create missing table numbers. |
| POST /manage/remove-table | Restaurant owner. Send id to retire a table and revoke its codes. Old orders remain accessible. |
| POST /manage/logout | Signed-in staff. Invalidates the session. |
| POST /manage/status | Kitchen or orders access. Send order id and next status. Owners, admins and order staff can serve or cancel. |
| POST /manage/order | Owner, admin or order staff. Table order or pickup with guest and phone. |
| POST /manage/booking | Owner, admin or reservations staff. Send reservation id and confirmed, cancelled, seated or no_show. |
| POST /manage/item, /manage/category | Restaurant owner only. Validated object with optional id for updates. |
| POST /manage/availability | Restaurant owner, admin or chef. Send only the dish id and available boolean. |
| POST /manage/table | Owner or restaurant admin. Validated object with optional id for updates. |
| GET /manage/qr/:id | Owner or admin. PNG of the active table’s persistent menu link. The dashboard returns menuUrl, qrMode and the qrUrl for each active table. |
| POST /manage/rotate | Owner or admin. Send table id to invalidate its old code. |
| POST /manage/member, /manage/access | Owner. Create an admin, chef or staff account, or set the active flag by id. |
| POST /manage/permissions | Owner. Send member id, role and permissions. Staff must have orders or reservations access. Ends existing member sessions. |
| POST /manage/settings, /manage/agent | Owner. Edit restaurant details or agent business settings. Agent writes include shared hours and booking limits. |
| POST /manage/resolve | Owner. Send callback request id. |

Local-only POST /transcribe accepts raw 16 kHz signed 16-bit mono PCM and returns a transcript. Voice and text share the chat endpoint. A finished response ends automatic listening. GET /health checks database readiness. See [tests](../tests/api.test.ts) for request examples.

## Platform routes

Use the prefix `/api/_platform` with the same JSON headers. Registration, login and password recovery accept anonymous requests. All remaining routes require a separate eight-hour platform cookie. Restaurant credentials never grant platform access. None of these routes are available on the guest listener.

| Route | Request and access |
| --- | --- |
| POST /register | Send name, slug, address, phone, owner, email and password of 12–128 characters. Returns 201 and pending status. A duplicate slug returns 409. |
| POST /login, /logout | Sign in with the platform email and password. Sign out with an empty JSON object. |
| POST /forgot-password, /reset-password | Same request fields as restaurant recovery. Tokens are restricted to the platform account. |
| GET /restaurants | Restaurant profiles, review status, owner and account information, order counts and served sales in paise. |
| POST /restaurants/:id/review | Send action approve, reject, reconsider, suspend or restore. A note is required to reject or suspend. A conflicting state returns 409. |
| GET /restaurants/:id/history | Optional offset. Returns 20 orders at a time and recent platform activity. |
| /workspace/:slug/manage | Management endpoints for an approved restaurant under the platform session. Menu and availability edits are reserved for the restaurant team. Use platform logout to end the session. |

Inactive restaurants return 404 on customer and management endpoints. Valid restaurant credentials at `/api/:slug/login` return 403 with the pending status or review reason until approval.
