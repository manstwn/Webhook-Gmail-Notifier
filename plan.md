# Webhook-to-Email App — Full Detailed Plan

> Complete, developer-ready specification for a small Node.js app that receives JSON webhooks and sends templated email(s) using parked SMTP identities. Stores all data as JSON files under `data/`.

---

## 1. Project goals

* Receive inbound JSON webhooks at user-created endpoints.
* Extract recipient email(s) and template data from incoming payloads.
* Render subject and body using a templating language (Handlebars recommended).
* Send email(s) via Nodemailer using a selected "Email Park" (parked SMTP identity).
* Provide a PIN-authenticated dashboard to manage endpoints, parked emails, and logs.
* Store all configuration, logs, and state in `data/*.json` files.
* Keep app simple, self-hostable (single Node.js process) and easy to extend.

## 2. Non-goals (out of scope for v1)

* Multi-user or multi-tenant support.
* Database-backed persistence (SQL/NoSQL). Only file-based storage.
* Advanced rate-limiting or queuing systems (no Redis / background workers) — retries are synchronous/in-process.
* Full SMTP provider management (no provider-specific SDKs) — generic SMTP via Nodemailer.

---

## 3. High-level architecture

* Express.js web server, single process.
* Routes:

  * Admin API + static dashboard UI (behind PIN auth).
  * Public webhook receivers at `/webhook/:endpoint`.
* Storage: atomic JSON files in `data/`.
* Email sending: Nodemailer per parked SMTP config.
* Template engine: Handlebars (supports iterations and conditionals).
* Logging: append-only `deliveries.json` (and optional daily log rotation into `data/logs/`).

---

## 4. Data models (detailed JSON schemas)

All files are stored in UTF-8 JSON. Use pretty `2`-space indentation for readability.

### 4.1 `data/pin.json`

```json
{
  "pinHash": "string" // bcrypt hash, required
}
```

### 4.2 `data/webhooks.json` (array)

Each object:

```json
{
  "id": "uuid-v4",
  "name": "string",
  "endpoint": "string", // path segment unique among active webhooks
  "recipientPath": "string|null", // dot-path or JSONPath (see notes); root allowed
  "recipientMode": "emails-array" | "single-email", // derived
  "subjectTemplate": "string", // Handlebars template
  "bodyType": "html" | "plain",
  "bodyTemplate": "string", // Handlebars
  "fromId": "park-id", // must match data/email_parks.json
  "secret": "string|null", // optional HMAC secret
  "active": true,
  "testPayload": { }, // optional sample JSON for quick tests
  "options": {
    "sendMode": "individual" | "bcc", // prefer individual (one mail per recipient)
    "maxRecipients": 500,
    "validateEmails": true
  },
  "createdAt": "ISO-8601",
  "updatedAt": "ISO-8601"
}
```

Notes:

* `recipientPath`: a dot-path like `data` or `payload.to` or JSONPath expression if you support it. Implementation can accept both (v1: only dot-path with optional array handling).
* `endpoint` example: `thisisendpointforyourwebhook` so public URL is `/webhook/thisisendpointforyourwebhook`.

### 4.3 `data/email_parks.json` (array)

Each object:

```json
{
  "id": "park-id",
  "name": "Display Name",
  "from": "display <email@example.com>",
  "smtp": {
    "host": "smtp.example.com",
    "port": 587,
    "secure": false,
    "user": "smtp-user",
    "pass": "encrypted-or-plain" // see secrets section
  },
  "meta": {
    "verified": false,
    "notes": "optional"
  },
  "createdAt": "ISO-8601"
}
```

Security note: store SMTP pass encrypted or obfuscated in the file; for local deployments `.env` values are recommended instead.

### 4.4 `data/deliveries.json` (append-only array)

Each delivery entry:

```json
{
  "id": "delivery-uuid",
  "webhookId": "uuid-v4",
  "endpoint": "string",
  "recipients": ["email1@example.com"],
  "payloadSample": { },
  "subject": "rendered subject",
  "bodyType": "html|plain",
  "status": "success" | "partial_failed" | "failed",
  "results": [
    { "to": "email", "status": "success|failed", "error": "string|null" }
  ],
  "attempts": 1,
  "sentAt": "ISO-8601"
}
```

### 4.5 `data/errors.json` (optional)

Global app errors, with timestamps and stack traces.

---

## 5. File system layout

```
/app
  /public          # static dashboard front-end (React/Vite or plain HTML+JS)
  /routes
  /lib
  server.js
/data
  pin.json
  webhooks.json
  email_parks.json
  deliveries.json
  errors.json
  logs/
.env
package.json
README.md
```

---

## 6. API endpoints & behaviors (full)

All admin APIs return JSON and require a session cookie set after PIN login.

### 6.1 Auth

* `POST /api/login` `{ pin: "1234" }` -> sets secure session cookie if PIN correct. Returns `{ ok: true }`.
* `POST /api/logout` -> clears cookie.

### 6.2 Webhooks management

* `GET /api/webhooks` -> list of webhook objects (mask secrets).
* `GET /api/webhooks/:id` -> single webhook detail (mask secret unless requested by owner).
* `POST /api/webhooks` -> create. Body must include `name`, optional `endpoint` (auto-generate if not provided), `recipientPath`, `fromId`, `subjectTemplate`, `bodyTemplate`, `bodyType`, optional `secret`.
* `PUT /api/webhooks/:id` -> update fields.
* `DELETE /api/webhooks/:id` -> delete (soft-delete by setting `active:false` or remove from array).
* `POST /api/webhooks/:id/test` -> run test send using `testPayload` in request body or `testPayload` saved in webhook. Returns send results.
* `GET /api/webhooks/:id/logs` -> list deliveries filtered by webhookId.

### 6.3 Email Park management

* `GET /api/email-parks`
* `POST /api/email-parks` -> add new parked SMTP identity (name, from, smtp object). Validate SMTP by performing a quick connection test.
* `PUT /api/email-parks/:id`
* `DELETE /api/email-parks/:id` -> if referenced by webhook, warn user and block or allow cascade.

### 6.4 Public webhook receiver

* `POST /webhook/:endpoint` (no auth): receives JSON body. Behavior:

  1. Lookup webhook by `endpoint` and `active:true`.
  2. If not found -> 404.
  3. Optionally verify HMAC signature header (`X-Hook-Signature`) if `secret` present.
  4. Parse payload, extract recipients using `recipientPath`.
  5. Validate recipients. If none -> 400 JSON with error and record in `deliveries.json`.
  6. Render templates against payload.
  7. Send emails (see send modes below).
  8. Append delivery entry to `deliveries.json` with results and metadata.
  9. Return `200 { results }` where results summarize per-recipient status.

Notes:

* Accept only `application/json`. Optionally accept `application/x-www-form-urlencoded` if sender posts a single JSON string.
* For large payloads, limit to e.g. 1MB (configurable).

---

## 7. Template rendering rules

* Use Handlebars as primary engine.
* Default behavior:

  * Simple value: `{{user.email}}` renders string.
  * HTML bodies: Handlebars escapes output by default. Use triple-stash `{{{rawHtml}}}` only for trusted HTML.
  * Arrays: To iterate, use `{{#each items}}...{{/each}}`.
  * Recipient extraction: `recipientPath` target must reference either an array of strings or single string. If it resolves to array, send to each item. If resolves to string, treat single recipient.
* Provide a preview UI to paste sample JSON and preview rendered subject/body and resulting recipients.

---

## 8. Sending strategy & edge cases

### 8.1 Send modes

* **Individual sends** (recommended): Send one email per recipient. Pros: granular logs, personalized headers; Cons: multiple SMTP transactions.
* **Single BCC send**: Send one message with recipients in `bcc`. Pros: fewer SMTP transactions; Cons: less granular logs and personalization.
  Default: **individual**.

### 8.2 Validation

* Validate email addresses with conservative regex before sending. If invalid, skip and log failure.

### 8.3 Retries

* On transient SMTP/network errors, retry up to 3 times in-process with backoff (1s, 5s, 15s). Record attempts in delivery entry.
* For permanent errors (like invalid recipient), mark as failed immediately.

### 8.4 Rate limits & throttling

* Implement simple throttle per webhook: max X sends per minute (configurable). For v1, allow a default like 60/minute.

### 8.5 Attachments

* v1: No attachments. Future: support `attachments` array in webhook or URL to fetch attachments.

---

## 9. Security & best practices

* **PIN login**: store bcrypt hash. Use `bcrypt` to verify.
* **Session**: use secure, HTTP-only cookie plus server-side session store in-memory with reasonable session lifetime.
* **Secrets**: `email_parks.smtp.pass` — either store encrypted on disk or require `SMTP_*` environment variables and store reference in `email_parks.json`.
* **Webhook verification**: support HMAC-SHA256 signature verification. Require header like `X-Hook-Signature: sha256=<hex>`.
* **CSRF**: admin UI should use same-site cookies and include CSRF tokens for state-changing requests.
* **Input sanitization**: never interpret template results as code. Escape outputs unless explicitly allowed.
* **File permissions**: restrict `data/` to the app user only on production.
* **TLS**: run behind HTTPS in production (NGINX, reverse proxy, or cloud provider).

---

## 10. Storage & concurrent writes

* Use atomic write helper: write to `file.tmp` then `fs.rename` to `file.json`.
* Implement an in-process mutex per file (simple promise queue) to avoid race conditions across concurrent requests.
* Danger: multiple Node processes (PM2 cluster) will conflict on file-based storage. Recommendation: single process in v1.

---

## 11. Logging & monitoring

* Deliveries: append to `data/deliveries.json`. Provide queries in memory (read file, filter) for dashboard views.
* Rotate logs daily by moving older entries into `data/logs/YYYY-MM-DD.json` to keep files manageable.
* Errors: append exceptions with stack traces to `data/errors.json` and optional `logs/` files.
* Dashboard should show counts: total sends, failures in last 24h, failed webhooks.

---

## 12. Dashboard (UI) — wireframes & UX

### Layout

* **Login** (enter PIN).
* **Main** (after login): left vertical menu (collapsed icons): `Dashboard`, `Webhooks`, `Email Park`, `Logs`, `Settings`, `Account`.

### Webhooks page

* List table: Name, Endpoint (public URL copy button), From, Recipients (preview), Active (toggle), Last 10 sends summary (success/failed counts), Actions (Edit, Delete, Test, View Logs).
* Create / Edit form: Name; Endpoint (auto-gen random 16-char slug, allow custom); Recipient Path (dot-path or JSONPath); From (dropdown); Subject Template editor (text); Body Type (html/plain); Body Template editor with live preview; Secret (optional, toggle visibility); Options (send mode, max recipients); Save.
* Test modal: paste sample JSON, preview recipients, rendered subject & body, and a `Send Test` button.

### Email Park page

* List parked emails (name, from, smtp host, verified flag). Actions: Edit, Test SMTP, Delete.
* Add form: name, from email, smtp host/port/secure/user/pass. Test connection button.

### Logs page

* Filter by webhook / status / date range. Click a row to open full payload, subject/body, and raw SMTP errors.

### Settings

* Change PIN, session timeout, global limits, SMTP default options.

---

## 13. Testing strategy

* Unit tests for: storage helper (atomic writes), template rendering (Handlebars API), recipient extraction logic, email validation.
* Integration tests for: create webhook -> post payload -> inspect `deliveries.json` and ensure emails attempted.
* Simulate concurrent webhook requests to verify locking.
* Use nodemailer `nodemailer-mock` or `smtp-tester` in tests to mock SMTP server.

---

## 14. Error handling & user feedback

* **Public webhook responses** must be informative and fast:

  * 200: `{ ok: true, results: [...] }` with per-recipient status.
  * 400: missing recipients or invalid JSON.
  * 404: no such endpoint.
  * 401: if signature verification fails.
* **Admin API** errors: include helpful messages and HTTP status codes. Mask internal stack traces.
* Admin UI: show friendly toasts and detailed logs on failures.

---

## 15. Deployment checklist

* Single-process Node app (recommended) with PM2 for restart on crash.
* Ensure `data/` persisted across restarts (mounted disk). If using cloud serverless (Vercel, Netlify), file-based storage is not persistent — use VM or VPS (DigitalOcean, AWS EC2) or container with persistent volume.
* Use `.env` for secrets: SESSION_SECRET, DEFAULT_SMTP_* for convenience.
* Use HTTPS via reverse proxy.

---

## 16. Backups & recovery

* Daily cron job to copy `data/` to `backup/` or remote storage (S3, rsync to another server).
* Provide `export` endpoint to download zipped `data/` for off-site backup.
* On startup, validate `data/` JSON schemas and repair or alert if corrupted.

---

## 17. Extensibility & future roadmap

* Add persistent DB (SQLite -> Postgres) for reliability and multi-process scaling.
* Add API keys and multi-user support.
* Add template marketplace / shared templates.
* Webhook transformations (allow mapping/JS transforms of payloads before templating) — careful with code injection.
* Add attachment support and file uploads.
* Add OAuth2 for SMTP (e.g., Gmail) to reduce password storage.

---

## 18. Minimal MVP implementation plan (phases — no time estimates)

* **Phase A — Core receiver**: implement `/webhook/:endpoint`, storage `webhooks.json`, basic template rendering, send via single default SMTP (from `.env`). Logging into `deliveries.json`.
* **Phase B — Admin API + PIN**: implement PIN login, CRUD for webhooks and email parks, simple UI to create webhooks, add parked email.
* **Phase C — Robustness**: add HMAC verification, retries, per-file locking, SMTP test on add, more detailed delivery logs and preview UI.
* **Phase D — Polish**: implement live preview, test modal, log rotation, export/import, edge-case handling.

---

## 19. Operational checklist (what to do after deploy)

* Set `SESSION_SECRET` in `.env`.
* Create initial PIN via CLI script or manual `pin.json` write (bcrypt hash generator included in repo tools).
* Add at least one Email Park (SMTP) and test.
* Create one webhook and test with sample payload.
* Configure backups.

---

## 20. Sample request & response examples

### Create webhook (admin)

`POST /api/webhooks`

```json
{
  "name": "Order notifications",
  "endpoint": "orders-ship",
  "recipientPath": "data.emails",
  "fromId": "park1",
  "subjectTemplate": "Order {{order.id}} shipped",
  "bodyType": "html",
  "bodyTemplate": "<p>Hi {{customer.name}}, your order {{order.id}} is shipped.</p>",
  "secret": "opt-secret"
}
```

### Incoming webhook (public)

`POST /webhook/orders-ship` with body

```json
{
  "order": { "id": "123" },
  "customer": { "name": "Budi" },
  "data": { "emails": ["a@example.com","b@example.com"] }
}
```

### Example response

```json
{
  "ok": true,
  "results": [
    { "to": "a@example.com", "status": "success" },
    { "to": "b@example.com", "status": "success" }
  ]
}
```

---

## 21. Implementation snippets & utilities (summary)

* `lib/storage.js`: atomic read/write + per-file in-memory lock queue.
* `lib/templater.js`: compile Handlebars templates, safe helpers for `join`, `toJson`, `lookupPath`.
* `lib/mailer.js`: Nodemailer wrapper supporting SMTP configs and retries.
* `routes/webhook.js`: public endpoint logic.
* `routes/admin.js`: CRUD routes.
* `scripts/init-pin.js`: create bcrypt hash for initial PIN.

---

## 22. Acceptance criteria (how to know v1 is done)

* App receives JSON at `/webhook/:endpoint` and sends expected emails based on sample webhook and parked SMTP.
* Admin can add/edit/delete webhooks and parked SMTP identities via UI.
* Deliveries logged and visible in dashboard logs.
* PIN protects admin UI.
* Files stored under `data/` and atomic writes prevent corruption in normal operation.

---

## 23. Next steps I can take for you (choose one)

* Generate a runnable Express project skeleton implementing core receiver + storage helpers.
* Generate the full server code for webhook receive + mailer + storage + simple admin API (no UI).
* Generate a React dashboard UI skeleton that talks to the admin API.
* Produce tests (unit + integration) for core modules.

---

If you'd like, I can now **scaffold the project** (create all files, `package.json`, and working server) or **generate the server code only** so you can run it locally. Tell me which and I will create the code next.
