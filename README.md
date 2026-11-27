# KrishiLink

Kannada-first agricultural workforce coordination prototype for Karnataka. Farmers, workers and labour coordinators are matched on crop/task skill, dates, wage, language, capacity and distance within a nearby-search radius (default 15 km).

Demo data is fictional. No payments, KYC, SMS/WhatsApp/push, live GPS or chat.

Source of truth: `KRISHILINK_PRDV2.md`. Working rules for the coding agent: `AGENTS.md`. Progress: `TASKS.md`. Deviations, limitations and command results: `IMPLEMENTATION_NOTES.md`.

## Layout

```text
apps/web         React 18 + Vite + TypeScript client
apps/api         Express + TypeScript + Mongoose server (/api/v1)
packages/shared  enums, Zod schemas, DTOs, error codes, taxonomy, i18n dictionaries (kn-IN, en-IN)
infra            docker-compose.yml (MongoDB 7 as a single-node replica set)
e2e              Playwright journey
```

## Setup

Install Node 20+ and Docker Desktop (or Docker Engine), then start Docker.

### Windows PowerShell

```powershell
Copy-Item .env.example .env
npm install
npm run db:up
npm run db:seed
npm run dev
```

### macOS / Linux

```bash
cp .env.example .env
npm install
npm run db:up
npm run db:seed
npm run dev
```

Web: http://localhost:5173. API health check: http://localhost:4000/api/v1/health. API reference (OpenAPI JSON): http://localhost:4000/api/v1/openapi.json.

MongoDB runs as a single-node replica set because booking confirmation uses transactions.

## Demo accounts

Created by `npm run db:seed`. All are fictional. Password for every account: `DemoPass123!`.

| Role        | Email                               |
| ----------- | ----------------------------------- |
| Farmer      | `farmer.demo@krishilink.local`      |
| Worker      | `worker.demo@krishilink.local`      |
| Coordinator | `coordinator.demo@krishilink.local` |
| Admin       | `admin.demo@krishilink.local`       |

The seed is idempotent (fixtures are keyed). Request dates are relative to the day you first seed, so reseed on a fresh database for fresh dates. The UI shows "Demo data - not real people or jobs" when `VITE_DEMO_MODE=true`.

## Scripts

| Script              | What it does                                                                    |
| ------------------- | ------------------------------------------------------------------------------- |
| `npm run dev`       | API and web together                                                            |
| `npm run dev:api`   | API only (tsx watch)                                                            |
| `npm run dev:web`   | Web only (Vite)                                                                 |
| `npm run db:up`     | Start MongoDB (waits until the replica set is healthy)                          |
| `npm run db:down`   | Stop MongoDB (data is kept in a Docker volume)                                  |
| `npm run db:seed`   | Idempotent seed: taxonomy and the PRD demo data                                 |
| `npm run test`      | Unit, API and component tests in all workspaces                                 |
| `npm run test:e2e`  | Playwright journey (starts its own API on an in-memory MongoDB and the web app) |
| `npm run typecheck` | `tsc --noEmit` in all workspaces                                                |
| `npm run lint`      | ESLint (includes jsx-a11y rules for the web app)                                |
| `npm run build`     | Production build of API and web                                                 |

### Testing notes

- API tests use `mongodb-memory-server` with a one-node replica set, so transactions are real. **The first run downloads a MongoDB 7 binary (about 600 MB)**, which is then cached.
- `npm run test:e2e` needs a browser once: `npx playwright install chromium`. It does not need Docker.

## Demo walkthrough (PRD section 21)

1. `npm run db:up`, `npm run db:seed`, `npm run dev`, open the web app (Kannada by default).
2. Sign in as the farmer. Open "Coffee picking - Mudigere": see the 8 required / 3 confirmed slots and the nearby matches. Kavitha (about 14 km) is listed and Mahesh (about 16 km) is not.
3. Settings: widen the radius from 15 km to 25 km. Shobha (about 20 km, her own radius is 25 km) now appears in the matches.
4. In a second browser, sign in as the worker, open Find work, apply to the coffee request. Back as the farmer: accept and confirm.
5. Basavaraj has an accepted application on the coffee request but is already confirmed on the sorting group on the same dates. Confirming him returns `SCHEDULE_CONFLICT`.
6. Sign in as the coordinator, open the sorting group, see mixed roster states, propose a worker, then confirm accepted workers.
7. Open Calendar and Safety and support, switch to English, and run `npm run test` and `npm run test:e2e`.

## Configuration

See `.env.example`. `DEFAULT_SEARCH_RADIUS_KM` (15) and `MAX_SEARCH_RADIUS_KM` (100) control the nearby-search radius. `JWT_SECRET` must be at least 32 characters when `NODE_ENV=production`. Optional: `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`, `BCRYPT_COST`, `RATE_LIMIT_LOGIN_MAX`, `RATE_LIMIT_REPORT_MAX`, `RATE_LIMIT_WINDOW_MS`.
