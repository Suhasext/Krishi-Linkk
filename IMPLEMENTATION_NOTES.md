# Implementation notes

## Deviations and decisions

- **PRD file name.** `AGENTS.md` refers to `KRISHILINK_PRD.md`. The repo contains `KRISHILINK_PRDV2.md` (version 1.1), which is treated as the source of truth.
- **Shared package is consumed as TypeScript source.** `@krishilink/shared` points `main`/`types` at `src/index.ts`. Vite and Vitest read it directly. The API build (`tsup`) bundles it, so there is no separate build step.
- **Locations are named places, not map points.** The PRD asks for an approximate map point. Clients choose a town or taluk from a built-in list (`PLACES` in `packages/shared/src/taxonomy.ts`). The server resolves it to approximate centre coordinates. No client ever sends or receives coordinates, which also removes the risk of leaking a worker's home location. No paid map provider is used.
- **Auth tokens.** The access token is a short-lived JWT (15 min) returned in the response body and held in memory by the web app. The refresh token is a random value stored hashed, sent as an httpOnly, SameSite=Lax cookie, rotated on every refresh. Presenting an already-used refresh token revokes all of that user's refresh tokens.
- **Request interval.** A request's work interval runs from `startDate startTime` to `endDate endTime` in Asia/Kolkata (UTC+05:30, no daylight saving). A multi-day request therefore blocks the whole span for overlap checks.
- **Overlap uses the PRD rule** `existing.start < newEnd AND existing.end > newStart`. Two concurrent bookings for one worker are serialized by incrementing `WorkerProfile.bookingSeq` inside the transaction, which closes the write-skew gap.
- **Boundary tolerance.** Radius and distance-band comparisons use a 1e-9 km tolerance so a point exactly on 15.0 km is included despite floating point error.
- **State machine additions.** `FILLED -> PUBLISHED` (a cancellation reopens a filled request, so capacity is released) and `WORKER_ACCEPTED -> CONFLICT` (a clash found at confirmation time) are not in the PRD table but follow from it.
- **Bookings are created CONFIRMED.** The PRD lists `POST /bookings/:id/accept` and `/decline` and an OFFERED booking state. No flow produces OFFERED bookings (the application accept step plays that role), so those two endpoints are not implemented.
- **Group requests have no farmer approval step.** The PRD mentions farmer approval "when applicable". A group request is owned by the coordinator and is confirmed by the coordinator once each worker has accepted. Workers always accept for themselves, and a coordinator cannot bypass that.
- **Group proposals with a clash** are stored with status `CONFLICT` (visible in the roster) instead of being rejected. Proposing a worker outside the radius, or with another ineligibility, is refused with `FORBIDDEN` and `details.reason = NOT_ELIGIBLE`.
- **Owner request lists are not radius-limited.** The search radius limits worker Find Work and owner-side matches. An owner always sees their own requests.
- **Worker readiness errors** use `FORBIDDEN` with `details.reason` (`ADULT_CONSENT_REQUIRED`, `PROFILE_INCOMPLETE`, `SAFETY_ACK_REQUIRED`, `NOT_ELIGIBLE`, `CONFIRMED_BOOKINGS_EXIST`) so the UI can explain what to do. The five stable PRD error codes are unchanged.
- **Duplicate applications** return `DUPLICATE_BOOKING` with `details.reason = APPLICATION_EXISTS`.
- **Taxonomy labels live in the i18n dictionaries.** The database stores stable keys only. Validation messages are message keys, and the web app translates them.
- **Web stack.** React Router and TanStack Query are used. React Hook Form is not: forms use controlled state with the shared Zod schemas. The calendar is an agenda grouped by Asia/Kolkata date.
- **Seed scope.** The seed creates the PRD fixtures (4 accounts, 12 workers, 5 requests, mixed group states). It refuses to run when `NODE_ENV=production`. Dates are relative to the first seed run.
- **Playwright runs on an in-memory MongoDB.** `npm run test:e2e` starts `apps/api/src/e2e/server.ts`, which uses `mongodb-memory-server`, so it needs no Docker.
- **Account deletion** is a soft delete (status `DELETED`, name and contact details cleared, refresh tokens revoked). Existing bookings are not cancelled automatically.

## Command results (2026-11-27, Windows, Node 24.11.0, npm 11.6.1)

| Command                  | Result                                                                                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`           | Pass                                                                                                                                                                               |
| `npm run typecheck`      | Pass (shared, api, web)                                                                                                                                                            |
| `npm run test`           | Pass: shared 50, api 190, web 10 (250 tests)                                                                                                                                       |
| `npm run build`          | Pass (api via tsup, web via tsc + vite)                                                                                                                                            |
| `npm run test:e2e`       | Pass: 1 Playwright journey (Chromium)                                                                                                                                              |
| `npx prettier --check .` | Pass                                                                                                                                                                               |
| `npm run db:seed`        | Pass: the real script ran twice against an in-memory MongoDB replica set, both runs giving 16 users, 5 requests, 6 bookings, 6 group assignments and 29 taxonomy rows (idempotent) |
| `npm run db:up`          | **Not run successfully.** The Docker daemon was not running in the build environment.                                                                                              |

## Known limitations

- `npm run db:up` and the Docker Compose replica-set healthcheck have never been run, so the Compose file is untested. It uses `localhost:27017` as the replica member host, which works for connections from the host machine.
- The project was built and tested on Node 24. It targets Node 20+ and has not been run on Node 20.
- Accessibility was checked with `eslint-plugin-jsx-a11y`, label/error association tests and the keyboard-operable controls. A full screen-reader and automated contrast audit was not run.
- Kannada strings were written for this prototype and have not been reviewed by a native speaker.
- The first API test run downloads about 600 MB of MongoDB binaries through `mongodb-memory-server`.
