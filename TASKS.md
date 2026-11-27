# Tasks

Phases follow PRD section 18.

## Phase 0: foundation

- [x] Monorepo with npm workspaces (`apps/web`, `apps/api`, `packages/shared`, `infra`)
- [x] Strict TypeScript, ESLint (with jsx-a11y), Prettier
- [x] `.env.example` with the PRD variables
- [x] Shared enums, Zod schemas, error codes, i18n dictionaries (kn-IN default, en-IN fallback)
- [x] API skeleton: config, request ID, response envelope, error handler, Zod validate middleware, structured logs with redaction
- [x] All required npm scripts exist
- [x] Docker Compose single-node MongoDB replica set (written)
- [ ] Run `npm run db:up` and `npm run db:seed` against a live Docker daemon (not possible in the build environment: Docker was not running)
- [x] Idempotent seed script (verified against an in-memory MongoDB replica set)

## Phase 1: auth, profiles, consent, search-radius settings

- [x] Register, login, refresh (rotating httpOnly cookie), logout, `/auth/me`, bcrypt hashes
- [x] JWT middleware, role guards, suspended accounts return 403 `ACCOUNT_SUSPENDED`
- [x] Worker, farmer and coordinator profiles (named places, never coordinates in responses)
- [x] Adult consent with timestamp, safety acknowledgement, account deletion (soft)
- [x] Search-radius settings (default 15 km, range 1-100, presets), saved per user
- [x] Auth, profile and settings UI

## Phase 2: taxonomy, requests, Find Work, dashboard

- [x] Taxonomy endpoint and admin toggle
- [x] Request create / edit / publish / pause / resume / cancel / complete, with state machine and locked fields after a booking
- [x] Validation of dates, times, wage, headcount and notes (field errors with message keys)
- [x] Find Work with crop, task, dates, distance, wage, language and group-size filters
- [x] Farmer dashboard, multi-step request form, request details, locale switch

## Phase 3: matching, applications, bookings, calendar, notifications

- [x] Haversine radius filter (14.9 / 15.0 / 15.1 km), mutual rule, scoring 0-100 with explanations
- [x] Applications, invitations, accept / reject / withdraw
- [x] Transactional booking confirmation: capacity, overlap, state, ownership, idempotency
- [x] Cancellation releases capacity exactly once
- [x] In-app notifications, calendar (Asia/Kolkata dates)

## Phase 4: groups, coordinator UI, reports, audit, safety

- [x] Group requests, proposals, worker consent, conflicts, replacement, confirm
- [x] Coordinator dashboard and roster
- [x] Reports (private, rate limited), admin views, append-only audit log
- [x] Safety and support page

## Phase 5: tests, accessibility, rate limits, verification, demo

- [x] Unit, API (Supertest), component and one Playwright journey
- [x] Labels and error association on every form field, keyboard-usable controls, status never by colour alone
- [x] Rate limits on login and reports, structured logs with request ID
- [x] OpenAPI JSON at `/api/v1/openapi.json` (guarded by a drift test)
- [x] README with Windows and macOS/Linux setup and the demo walkthrough
- [ ] Fresh-clone verification with real Docker MongoDB
