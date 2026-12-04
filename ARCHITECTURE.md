# Vendor Sync Dashboard — architecture

Embedded Shopify admin app that pulls 4over and SanMar catalogs into a dashboard
and syncs them to Shopify through **one shared writer**.

```
Browser (Shopify admin iframe)
  app/modules/*        React UI, one folder per feature (dashboard, vendors, jobs, shared)
  app/shared/*         constants + DTO types safe for the browser (no secrets, no server code)
        │  same-origin fetch, App Bridge attaches the Shopify session token
        ▼
Web process (react-router serve)
  app/routes/*         THIN: apiRoute()/requireAdmin → zod-validate → call a service → DTO out
  app/.server/         server-only (the build fails if browser code imports it)
    auth/guard.ts        session-token check + ALLOWED_SHOPS (+ optional ALLOWED_STAFF_EMAILS) + rate limits
    http/api.ts          wrapper for every /app/api route: method → CORS → auth → rate limit → handler
    security/            log redaction, TLS hardening, CORS policy, rate limiter, HTML sanitiser
    validation/          zod schemas for every param, query and body
    services/            use-cases: queue/cancel jobs, vendor summaries, product views
    repositories/        the only Prisma access (parameterized; raw *Unsafe SQL is lint-banned)
        │  SyncJob rows (queued)            ▲ progress, log, counters
        ▼                                   │
Worker process (npm run worker)
  worker/index.ts      claims one job at a time (one active job per vendor)
  app/.server/sync/    fetch job, push job, key reconciliation, preflight
  app/.server/vendors/ adapters → normalized CatalogFamily (read-only toward vendors)
    fourover/            signed REST client + grouping rules (validated: npm run validate:fourover-rules)
    sanmar/              SFTP download + EPDD/SDL CSV + ported Pantone/colour/image/PDF logic
  app/.server/shopify/ shared writer for every vendor (productSet + metafields + metaobjects + files + inventory)
```


## Security standards

| Standard | How it is met | Where |
|---|---|---|
| HTTPS / TLS 1.2+ | App URL must be https (HSTS header on every response). Outbound TLS minimum pinned to 1.2; the app refuses to start with `NODE_TLS_REJECT_UNAUTHORIZED=0`. 4over is only called at `https://…4over.com`, redirects refused. | `security/hardening.ts`, `http/headers.ts`, `vendors/fourover/client.ts` |
| CORS | `/app/api/*` is same-origin only: foreign `Origin`, `Sec-Fetch-Site: cross-site/same-site`, `Origin: null` and preflights get 403. No `Access-Control-Allow-*` header is ever sent. | `security/origin.ts`, `http/api.ts` |
| IP allowlisting | 4over-side setting: once hosted on a static IP, ask 4over support to bind the keys to it and set `FOUROVER_IP_ALLOWLIST_CONFIRMED=true` (shown in API security). | `.env` |
| Authenticated users | Every loader and endpoint calls `requireAdmin`: Shopify OAuth install + 1-minute session-token JWTs verified per request, store allowlist, optional staff allowlist. | `auth/guard.ts` |
| Filtered payloads | The browser receives explicit DTOs only (never DB rows, vendor payloads or config). 4over responses are zod-validated and reduced to used fields; vendor HTML is sanitised before it is written to Shopify. | `shared/dto.ts`, `fourover/client.ts`, `security/html.ts` |
| Validated input | zod on every param, query and body; values are validated again before they go into a 4over URL (UUIDs, integer paging). Dashboard searches query the local DB only — never forwarded to 4over. | `validation/schemas.ts`, `fourover/client.ts` |
| Cache + rate limits | Catalogs live in SQLite (`VendorProduct`); page loads never call 4over. Inbound: per-client and per-store limits, plus tighter buckets for job starts, connection tests, settings and uploads (429 + Retry-After). Outbound: `FOUROVER_MAX_RPS` throttle, Retry-After-aware backoff, 40k-request budget per run, one active job per vendor. | `security/rateLimit.ts`, `fourover/client.ts` |
| Secrets masked in logs | Every `console.*` call (ours, Shopify's, Prisma's) is scrubbed: key/signature/token/password params, auth headers, Shopify tokens, JWTs, emails, and the exact values of every configured secret. Job errors/logs and connection-test messages are scrubbed before they are stored or shown. | `security/redact.ts`, `sync/jobReporter.ts`, `sync/runner.ts` |

## Data model (prisma/schema.prisma)

| Table | Purpose |
|---|---|
| `SyncJob` | queued/running/finished jobs with counters + last ~200 log lines |
| `VendorMapping` | vendor key → Shopify GID for collections, products, variants, metaobjects, files |
| `VendorProduct` | latest catalog snapshot per vendor (what the dashboard shows and what a push writes) |
| `VendorSetting` | credentials entered on the Settings page (override `.env`; secrets AES-256-GCM encrypted with `SETTINGS_ENCRYPTION_KEY`, never sent to the browser) |

## Settings and SanMar uploads

- **Settings page** (`/app/settings`): 4over API keys and SanMar SFTP login. Secret fields are write-only;
  blank = keep the saved value. **Test connection** calls 4over / lists the SanMar SFTP folder.
- **SanMar → Catalog files**: upload `SanMar_EPDD.csv` / `SanMar_SDL_N.csv` from the browser in 8 MB
  chunks (works through the dev tunnel's ~100 MB request limit). The header is checked before the file
  replaces the current one; a rejected or interrupted upload never touches it. Then **Fetch catalog from
  uploaded files** runs a fetch that skips the SFTP download.

## Job types

- **Fetch catalog** — vendor → `VendorProduct`. Refuses to replace the catalog if the vendor suddenly
  returns < 50% of the previous count (outage guard; `force` overrides).
- **Sync to Shopify** — `VendorProduct` → Shopify. Unchanged products (content hash) are skipped
  without any Shopify call. **Dry run** plans without writing.
- **Fetch + sync** — both.

## Shopify write rules (protect the existing catalog)

- Existing products are found via `VendorMapping`, then by SKU — never re-created.
- A product already linked to a different family is a *conflict* → skipped and logged.
- An update that would delete > 50% of a product's variants is skipped unless `force`.
- Title/description are written on create only (or with **Overwrite titles & descriptions**).
- `productSet` only receives options + variants. Collections, tags, media and other metafields are
  written additively, so merchant-added collections/images/metafields are never removed.

## First-time setup

1. Root `.env` from `.env.example` (Shopify app env via `npx shopify app env show`, vendor keys,
   `ALLOWED_SHOPS`).
2. `npx prisma migrate deploy`
3. `npm run import:legacy` — loads the existing links from `4over-sync/data/mapping.json` and
   `sanmar/data/mapping.json` (idempotent; `-- --dry` to preview).
4. `npm run deploy` (updates scopes) and approve the new scopes in the store.
5. `npm run dev` (web) and, in a second terminal, `npm run worker`.
6. In the dashboard: **Fetch catalog**, then **Preview sync to Shopify** (dry run) with a small
   *Limit*, review the log, then run the real sync.

The old `4over-sync/` and `sanmar/` scripts are untouched and can be removed once the dashboard
has been verified against the live store.
