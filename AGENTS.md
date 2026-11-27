# AGENTS.md

Standing instructions for the coding agent working on **KrishiLink**.

## Source of truth

- `KRISHILINK_PRD.md` is the source of truth. Before each task, read the PRD sections that apply to it.
- If the PRD is unclear or contradicts itself, make the smallest reasonable choice, and record it in `IMPLEMENTATION_NOTES.md`. Do not silently change requirements.
- Preserve useful existing assets in the repo. Do not delete or rewrite working code without a reason.

## Project summary

KrishiLink is a Kannada-first agricultural workforce coordination prototype for Karnataka. Farmers, workers, and labour coordinators are matched on crop/task skill, dates, wage, language, capacity, and **distance within a search radius (default 15 km)**.

Stack: React 18 + Vite + TypeScript (web), Node 20 + Express + TypeScript + Mongoose (API), MongoDB 7 via Docker Compose, Zod for validation, Vitest / Supertest / React Testing Library / Playwright for tests.

Repository layout:

```text
apps/web        React + Vite client
apps/api        Express + TypeScript server
packages/shared shared enums, Zod schemas, API types, i18n keys
infra           docker-compose.yml
```

## How to work

1. Work **one phase at a time**, in the order in PRD section 18 (Phase 0 to Phase 5). Do not start a later phase until the current phase's checks pass.
2. Keep changes small and focused on the task you were given. Do not refactor unrelated code.
3. Before declaring a task done, run: `npm run lint`, typecheck, `npm run test`, and `npm run build`. Fix failures instead of skipping or deleting tests.
4. Never claim something works unless you ran it. State clearly what you ran and what you could not run.
5. Update `TASKS.md` (if present) by ticking completed items.
6. Record deviations, limitations, and command results in `IMPLEMENTATION_NOTES.md`.

## Required npm scripts

`npm run dev`, `dev:web`, `dev:api`, `db:up`, `db:seed`, `test`, `test:e2e`, `lint`, `build`.

## Hard rules

### Code quality
- TypeScript strict mode everywhere. No `any` unless justified in a comment.
- Validate every API request body, query, and param with Zod, using shared schemas from `packages/shared`.
- API responses use the envelope `{ "data": ..., "error": null, "meta": { "requestId": "..." } }`. Errors carry `code`, `messageKey`, and `details`.
- Use the stable error codes from the PRD: `CAPACITY_FULL`, `SCHEDULE_CONFLICT`, `REQUEST_STATE_CHANGED`, `DUPLICATE_BOOKING`, `ACCOUNT_SUSPENDED`.

### Security and privacy
- Enforce authentication, role, and ownership checks **on the server** for every endpoint. Never rely on the UI to hide actions.
- Store only password hashes (argon2 or bcrypt). Never log passwords, tokens, or secrets.
- Sanitize free-text notes. Rate-limit login and report endpoints.
- **Never expose a worker's home coordinates** in any API response, log, or UI. Return only a rounded `distanceKm`.
- Do not collect Aadhaar, bank details, caste, religion, medical records, or identity documents.
- Demo credentials and demo data live **only** in the seed script, never in normal code paths.

### Nearby search (search radius)
- Default radius is **15 km** for farmers, workers, and coordinators. Allowed range 1-100 km, read from `DEFAULT_SEARCH_RADIUS_KM` and `MAX_SEARCH_RADIUS_KM`.
- Radius is a **hard filter**. Distance uses Haversine on the server and a result is included when `distance <= radius`.
- Owner-side matches are mutual: effective radius = the smaller of the request's radius and the worker's own radius.
- Users or requests without coordinates are excluded from radius results and prompted to add a location.
- Call the feature "nearby search" or "search radius". Do not call it geofencing (live GPS is out of scope).

### Bookings and data integrity
- Booking confirmation must run in a **MongoDB transaction** and atomically check capacity, schedule overlap, application state, ownership, and idempotency key.
- Overlap rule: `existing.start < newEnd AND existing.end > newStart`. Adjacent intervals (old end equals new start) are allowed.
- Cancellation releases capacity exactly once, only on `CONFIRMED -> CANCELLED`.
- Audit events are append-only. Audit timestamps in UTC; work intervals compared in Asia/Kolkata.
- MongoDB transactions require a replica set. Docker Compose must start MongoDB as a single-node replica set.

### Localization and accessibility
- Kannada (`kn-IN`) is the default language, English (`en-IN`) the fallback. No user-facing string may be hardcoded outside translation dictionaries. Missing keys fall back to English and log a warning in development.
- Every form input has a label and an associated error message. Core flows work with keyboard only. Status is never conveyed by color alone. Text contrast at least 4.5:1.

### Scope
- Out of scope: payments, KYC, background checks, SMS/WhatsApp/push, live GPS, chat, public ratings, ML recommendations. Do not add them.
- No paid services or real personal data. All fixtures are fictional, and the UI shows "Demo data - not real people or jobs" in demo mode.

## Testing expectations

- Unit tests: matching score, Haversine distance, radius filtering (including 14.9 / 15.0 / 15.1 km and mutual cases), overlap logic, state transitions, capacity, idempotency.
- API tests (Supertest): auth and role guards, ownership checks, concurrent booking confirmation for one remaining slot (exactly one success, one `CAPACITY_FULL`), validation errors.
- One Playwright journey: farmer publishes request, worker applies, farmer accepts and confirms, booking appears on the calendar.
- See PRD section 17 for the full acceptance list.

## When unsure

Ask a short clarifying question or choose the smallest safe option and note it in `IMPLEMENTATION_NOTES.md`. Do not invent features that are not in the PRD.

## Agent skills

### Issue tracker

Issues and specs are GitHub Issues in `Suhasext/Krishi-Linkk` (via the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.
