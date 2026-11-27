# KrishiLink PRD

**Status:** Implementation-ready prototype specification  
**Version:** 1.1  
**Date:** 2026-11-26  
**Region:** Karnataka, India

> **v1.1 change:** Adds a default **15 km nearby search radius** for all three working roles (farmer, worker, coordinator), adjustable in Settings and per request. Radius filtering is a hard filter, not just a score factor. See sections 8, 11, 12, 13, 15, 16 and 17.

## 1. Product summary

KrishiLink is a Kannada-first agricultural workforce coordination platform for Karnataka. It connects farmers and estate owners with adult agricultural workers and labour coordinators for dated crop work. The prototype covers crop/task skills, date and location matching, wages, worker capacity, group requests, acceptance and booking, schedule conflicts, demo data, and safety-aware consent.

Roles:

- **Farmer / estate owner:** manages farm, creates requests, reviews matches, accepts applications, confirms workers, and manages capacity.
- **Adult worker:** maintains skills and availability, finds nearby work, applies or responds to invitations, and manages bookings.
- **Labour coordinator:** creates group requests, proposes consenting adult workers, tracks responses, and confirms assignments.

Core flow: publish request -> calculate eligible matches within the search radius (default 15 km) -> worker applies or receives invitation -> owner accepts -> server confirms a race-safe booking -> calendars and notifications update.

## 2. Goals and prototype success criteria

- A seeded user completes request-to-booking in under five minutes.
- Requests clearly show crop, task, dates, hours, approximate location, wage, required/filled headcount, and status.
- Matching uses skill, dates, distance, wage, language, and capacity.
- Nearby search: farmers, workers, and coordinators each see only results within a default 15 km radius, which they can change in Settings or per request (section 13).
- Server transactions prevent overbooking, duplicate bookings, and overlapping confirmed work.
- Group coordination requires worker consent and exposes pending/conflict states.
- Kannada is default; English covers every core screen.
- The demo runs locally with MongoDB and no paid integrations.

A reviewer must be able to sign in as each role, create/use fixtures, complete the flows, switch language, and run automated acceptance tests.

## 3. Proposed assumptions

These are implementation assumptions for the prototype:

- Web: React 18+, TypeScript strict, Vite, React Router, TanStack Query, React Hook Form, Zod, Tailwind CSS or CSS modules.
- API: Node.js 20+, TypeScript, Express, Zod, Mongoose.
- Database: MongoDB 7+ locally through Docker Compose; Atlas optional.
- Auth: bcrypt/argon2 hashes, JWT access token, refresh token or documented local equivalent.
- Tests: Vitest, Supertest, React Testing Library, one Playwright journey.
- Maps: approximate latitude/longitude and local distance calculation; no paid map provider.
- Nearby search: server-side Haversine radius filtering on approximate coordinates. This is a radius (proximity) search, not live-GPS geofencing; the term "geofencing" is not used in the product.
- Search radius defaults: 15 km default, 1 km minimum, 100 km maximum (configurable via environment variables).
- Notifications: in-app records/toasts only; no SMS, WhatsApp, or push.
- Payments: wage is informational; no payment processing.
- Locales: Kannada kn-IN default and English en-IN fallback.
- All fixture names, phones, coordinates, and messages are fictional.

## 4. Scope

In scope: authentication, role access, profiles, adult consent, nearby search radius and settings, crop/task taxonomy, request lifecycle, matching, applications/invitations, race-safe bookings, overlap checks, group requests, calendar, notifications, reports, audit events, localization, seeds, tests, and local setup.

Out of scope: payments/escrow, KYC or identity documents, background checks, insurance/payroll/legal contracts, SMS/WhatsApp/voice/push, live GPS tracking, device geofencing triggers, route optimization, public ratings, ML recommendations, real-time chat, multi-state expansion, and production moderation operations.

## 5. Roles and permissions

Farmer can manage own farm and requests, view matches, invite workers, accept/reject applications, confirm/cancel bookings, and request replacements. Worker can manage own skills, service radius, languages, availability, wage preference, applications, invitations, bookings, and safety reports. Coordinator can manage an organization, create group requests, invite consenting adult workers, propose/replace workers, and track capacity. Admin can view users/requests/bookings/reports/audit events, suspend users, resolve reports, and edit taxonomy. Farmer, worker, and coordinator can each set a default search radius in Settings. Every API enforces ownership and role checks server-side.

## 6. State machines

Request: DRAFT -> PUBLISHED -> PAUSED -> PUBLISHED; PUBLISHED -> FILLED; PUBLISHED or PAUSED or FILLED -> CANCELLED; FILLED -> COMPLETED.

Application: PENDING -> ACCEPTED, REJECTED, or WITHDRAWN; ACCEPTED -> CANCELLED.

Booking: OFFERED -> CONFIRMED or DECLINED; CONFIRMED -> CANCELLED, COMPLETED, or NO_SHOW.

Group assignment: PROPOSED -> WORKER_ACCEPTED -> CONFIRMED; PROPOSED -> DECLINED or CONFLICT; CONFIRMED -> CANCELLED.

## 7. Pages

Public/auth: landing page, sign in, registration, forgot-password prototype. Shared shell: responsive header with locale, role, notifications, profile, navigation, loading/empty/error states, and accessible toasts.

**Settings (all roles):** Search radius control with presets (5, 10, 15, 25, 50 km) and a custom value from 1 to 100 km, defaulting to 15 km. Workers also set their home or native place (village/taluk/district plus an approximate map point) here and in onboarding. A short note explains that the radius is measured from the worker's home area or the job's approximate location, and that exact home coordinates are never shown to others.

Farmer: dashboard; multi-step create request (with optional per-request radius override); request details with applications, confirmed workers, and activity; match cards with score explanation; calendar.

Worker: onboarding/profile; Find Work filters for crop, task, dates, distance (defaults to the worker's saved radius, 15 km), wage, language, and group size; work details; applications; bookings/calendar; safety/support report form.

Coordinator: dashboard; create group request; group roster with invite/propose/replace states; group details with required/proposed/accepted/confirmed/conflict counts; calendar.

Admin: users, requests, bookings, reports, audit log. Minimal UI is acceptable, but authorization is required.

## 8. Functional requirements

- Register with unique email or phone, password, role, locale, and consent; store only password hashes.
- Worker/coordinator work actions require adult confirmation, timestamp, complete profile, and first-use safety acknowledgement.
- Worker profile stores crop/task skill and proficiency, home area (native place: village/taluk/district and approximate coordinates, used only for distance), search radius (default 15 km), languages, availability, wage preference, and transport.
- Farmer profile stores farm name, crops, approximate location, default search radius (default 15 km), and preferred contact method.
- Coordinator profile stores organization name, base location, and default search radius (default 15 km).
- Nearby search: every owner-side, coordinator-side, and worker-side result list is limited to the active search radius. The radius defaults to 15 km, can be changed in Settings (1-100 km), and can be overridden for a single request or search without changing the saved default. Radius values outside 1-100 return a field error.
- Draft publishing requires crop/task, dates, times, approximate location, headcount, wage amount/unit, site notes, and safety notes.
- Dates are ISO; times use Asia/Kolkata; end cannot precede start; same-day end must be later; headcount is 1–500; wage is positive and unit is PER_DAY, PER_HOUR, or PER_TASK.
- Owner can publish, pause, resume, cancel, complete, and edit. Date/location/wage/headcount changes after confirmed bookings require cancellation or re-confirmation.
- Matching eligibility requires active account, adult consent, complete profile, compatible skill, availability, location within the effective search radius, no overlapping confirmed booking, and no duplicate assignment.
- Worker applies; owner accepts/rejects; owner/coordinator invites; worker accepts/declines; duplicate applications are rejected.
- Booking confirmation atomically checks capacity, overlap, application state, ownership, and idempotency.
- Return stable conflicts: CAPACITY_FULL, SCHEDULE_CONFLICT, REQUEST_STATE_CHANGED, DUPLICATE_BOOKING.
- Cancellation releases capacity once and writes audit event.
- Group requests support total headcount, roster invitations, worker acceptance, conflicts, replacement, and farmer approval when applicable.
- Calendar lists requests/bookings by local date; notifications cover application, invitation, acceptance, rejection, confirmation, cancellation, and conflict.
- Any authenticated user can report unsafe conditions, harassment, wage mismatch, or impersonation; reports are private and auditable.

## 9. Nonfunctional requirements

Use strict TypeScript, lint, formatting, Zod validation, sanitized notes, login/report rate limits, structured logs with request ID, and no secrets in logs. Target API p95 under 500 ms with fixtures and production web first render under 2.5 seconds locally. Use semantic headings, labels, visible focus, keyboard navigation, non-color status indicators, and 4.5:1 text contrast. Store audit timestamps in UTC; compare work intervals in Asia/Kolkata. Never expose worker home coordinates or identity documents. No core string is hardcoded outside translation dictionaries.

## 10. Proposed architecture

~~~text
apps/web       React + Vite client
apps/api       Express + TypeScript server
packages/shared shared enums, Zod schemas, API types, i18n keys
infra           docker-compose.yml
~~~

The web app calls /api/v1. The API owns authorization, validation, matching, capacity, overlap, audit events, and stable error codes. Use normalized intervals for comparison and snapshots for booking display. Document deviations in IMPLEMENTATION_NOTES.md.

## 11. Data model

Use Mongoose and ObjectId/string IDs.

**User:** id, role FARMER/WORKER/COORDINATOR/ADMIN, name, unique sparse email/phone, passwordHash, preferredLanguage, status ACTIVE/SUSPENDED/DELETED, isAdultConfirmed, adultConsentAt, termsVersion, privacyConsentAt, timestamps.

**WorkerProfile:** userId, skills[{cropId,taskId,proficiency}], homeArea{district,taluk,village,lat,lng} (approximate, never exposed to other users), searchRadiusKm (default 15, range 1-100), languages, availability[{startDate,endDate,startTime,endTime}], wagePreference, transport, profileComplete, safetyAcknowledgedAt.

**FarmProfile:** userId, farmName, crops, location{district,taluk,village,lat,lng}, searchRadiusKm (default 15, range 1-100), preferredContact.

**CoordinatorProfile:** userId, organizationName, baseLocation{district,taluk,village,lat,lng}, searchRadiusKm (default 15, range 1-100).

**WorkRequest:** ownerUserId, optional coordinatorUserId/farmProfileId, kind INDIVIDUAL/GROUP, status, cropId, taskId, title, description, startDate, endDate, startTime, endTime, timezone, approximate location{district,taluk,village,lat,lng}, searchRadiusKm (optional per-request override; defaults to the owner's or coordinator's saved radius), headcountRequired, wage{amount,currency INR,unit}, siteNotes, safetyNotes, filledCount, version, timestamps.

**Application:** requestId, workerUserId, source WORKER_APPLIED/OWNER_INVITED/COORDINATOR_PROPOSED, status PENDING/ACCEPTED/REJECTED/WITHDRAWN, message, response timestamps. Unique index requestId + workerUserId.

**Booking:** requestId, workerUserId, applicationId, confirmedByUserId, status OFFERED/CONFIRMED/DECLINED/CANCELLED/COMPLETED/NO_SHOW, normalized interval, date/wage/location snapshots, cancellationReason, timestamps. Index worker/status/interval and request/status.

**GroupAssignment:** requestId, workerUserId, coordinatorUserId, status PROPOSED/WORKER_ACCEPTED/DECLINED/CONFLICT/CONFIRMED/CANCELLED, consentAt, timestamps. Unique requestId + workerUserId.

**Notification, Report, AuditEvent:** actor/recipient, type/action, related IDs, localized message key/data, read/state, before/after summary, request ID, timestamps. Audit events are append-only.

## 12. API contract

Base URL /api/v1. JSON envelope:

~~~json
{"data":{},"error":null,"meta":{"requestId":"..."}}
~~~

Errors contain code, messageKey, and details. Responses that include nearby results expose only a rounded `distanceKm` (nearest km) and never latitude/longitude of a worker's home area.

Auth: POST /auth/register, /login, /refresh, /logout; GET /auth/me. Profiles/taxonomy: GET /taxonomies; GET/PUT /users/me/profile; GET/PUT /users/me/settings (searchRadiusKm); POST /users/me/consents; DELETE /users/me. Requests: GET /requests with filters (optional maxDistanceKm; defaults to the caller's saved searchRadiusKm); POST /requests; GET/PATCH /requests/:id; POST /requests/:id/publish, pause, cancel, complete; GET /requests/:id/matches (optional maxDistanceKm; defaults to the request's radius). Applications: POST/GET /requests/:id/applications; PATCH /applications/:id with ACCEPT/REJECT/WITHDRAW; worker application/invitation lists. Bookings: POST /requests/:id/bookings with applicationId and idempotencyKey; GET /bookings; GET /bookings/:id; POST /bookings/:id/accept, decline, cancel. Groups: POST /group-requests; GET /group-requests/:id; POST /group-requests/:id/assignments; PATCH /group-assignments/:id; POST /group-requests/:id/confirm. Notifications: GET /notifications; POST /notifications/:id/read. Reports: POST /reports; admin list/update.

## 13. Matching algorithm and nearby search

**Terminology.** The feature is called **nearby search** (search radius). It is a server-side distance filter on approximate coordinates, not live-GPS geofencing.

**Search radius rules**

- Default radius is **15 km** for farmers, workers, and coordinators. Allowed range is 1-100 km (presets 5, 10, 15, 25, 50 km, or custom). Defaults and limits come from `DEFAULT_SEARCH_RADIUS_KM` and `MAX_SEARCH_RADIUS_KM`.
- Each user changes their saved default in Settings. A per-request or per-search override applies only to that request or search and does not change the saved default.
- Reference points: for a worker, the home area (native place) set in the profile; for a farmer or coordinator, the approximate location of the work request.
- Distance uses the Haversine formula on the server. A result is included when distance <= radius (exactly 15.0 km is included at the 15 km default). Displayed distance is rounded to the nearest km.
- **Owner-side matches** (`GET /requests/:id/matches`) are mutual: the effective radius is the smaller of the request's radius and the worker's own `searchRadiusKm`. A worker 20 km away with a 15 km radius is excluded even if the owner searches 25 km.
- **Worker-side Find Work** lists requests within the worker's active radius (saved default or per-search override).
- Users without usable coordinates (worker without a home area, request without a location) are not returned in radius results and are prompted to complete their location. A complete profile requires coordinates.
- Radius is a hard filter. Distance also contributes to the score, scaled to the active radius.

**Filter first:** active account, adult consent, complete profile, compatible crop/task skill, availability overlap, location within the effective search radius, no overlapping confirmed booking, and no existing assignment.

**Score 0-100:**

- skill 35: exact crop/task experienced 35, intermediate 30, beginner 22, partial 10-18;
- distance 20, relative to the effective radius R: <= R/3 gives 20, <= 2R/3 gives 15, <= R gives 8 (at 15 km: 5, 10, 15 km);
- availability 20: full interval 20, date-only 12, else 0;
- wage fit 10: within preference 10, no preference 6, outside 2;
- language 10: Kannada 10, another declared match 6, no match 2;
- completeness/reliability 5.

Sort score descending, distance ascending, profile creation ascending, worker ID ascending. Show factor explanations, including the rounded distance. A score never replaces consent or booking validation.

## 14. Race-safe capacity and overlap

The API is authoritative. In a MongoDB transaction: load request and application; verify owner/coordinator access; verify request state and accepted application; query worker CONFIRMED bookings using existing.start < newEnd AND existing.end > newStart; atomically update request only when filledCount < headcountRequired and version matches; create booking with idempotency key; increment filledCount/version and set FILLED when full; write audit and notifications; commit.

Concurrent confirmation for one remaining slot yields exactly one success. Repeating the same idempotency key returns the original result. Cancellation decrements only on CONFIRMED -> CANCELLED. Adjacent intervals where old end equals new start are allowed.

## 15. Consent, privacy, safety

Require adult confirmation and timestamp for workers/coordinators. Do not collect Aadhaar, bank details, caste, religion, medical records, or identity documents. Store/display approximate work location only; never expose worker home coordinates. Nearby search computes distance on the server and returns only a rounded distance; workers are told that their home area is used for distance but never shown to others. Show wage, hours, transport expectations, site/safety notes before acceptance. Require safety acknowledgement before first acceptance. Provide a private report form and a plain-language instruction to contact local emergency services; do not present the app as emergency response. Support account deletion request and soft-delete state. Do not imply employment, insurance, wage guarantee, or legal certification; include prototype terms.

## 16. Seed fixtures and demo workflows

Fictional demo accounts:

- farmer.demo@krishilink.local / DemoPass123!
- worker.demo@krishilink.local / DemoPass123!
- coordinator.demo@krishilink.local / DemoPass123!
- admin.demo@krishilink.local / DemoPass123!

Show banner: Demo data — not real people or jobs.

Crops: coffee, paddy, ragi, arecanut, coconut, pepper, banana, sugarcane, vegetables. Tasks: harvesting, picking, pruning, weeding, planting, transplanting, spraying support, sorting, drying, packing, nursery work, estate maintenance. Districts: Chikkamagaluru, Kodagu, Hassan, Shivamogga, Dakshina Kannada, Udupi, Mysuru, Mandya.

Seed one farmer near Chikkamagaluru, one near Mandya, four varied adult workers, one coordinator with six fictional workers, and one worker with an intentional overlap. Include nearby-search fixtures: one worker about 14 km and one about 16 km from the Mudigere coffee request (inside and outside the 15 km default), and one worker whose own radius is 25 km. Seed:
1. Coffee picking/Mudigere, published, 8 required, 3 confirmed, INR 650/day.
2. Paddy transplanting/Mandya, published, 12 required, 0 confirmed, INR 700/day.
3. Arecanut maintenance/Koppa, paused, 5 required.
4. Coffee sorting group/Chikkamagaluru, published, 6 required, mixed assignment states.
5. Completed ragi weeding history item.

Seed by stable fixture keys so reruns are idempotent.

## 17. Acceptance tests

- Farmer publishes valid coffee request; it becomes searchable PUBLISHED.
- Matching worker sees it with score and explanation.
- Worker applies; farmer sees PENDING; farmer accepts and confirms; booking is CONFIRMED, capacity increments, notifications exist.
- Calendar shows booking in Asia/Kolkata.
- New farmer, worker, and coordinator accounts default to a 15 km search radius.
- Owner matches include a worker at 14.9 km and 15.0 km and exclude one at 15.1 km (default radius).
- Changing the saved radius to 25 km in Settings includes a worker at 20 km; a per-request override does the same without changing the saved default.
- Mutual rule: worker radius 15 km, owner radius 25 km, worker at 20 km is excluded from matches.
- Worker Find Work shows only requests within the worker's radius; raising the radius reveals farther requests.
- Users or requests without coordinates are excluded from radius results and prompted to add a location.
- Radius values below 1 or above 100, or non-numeric, return a field error.
- API responses never include a worker's home coordinates; distance is rounded to the nearest km.
- Two concurrent confirmations for one remaining slot yield one success, one CAPACITY_FULL, no duplicate.
- Overlapping confirmed booking yields SCHEDULE_CONFLICT; adjacent intervals are allowed.
- Worker cannot edit farmer request; farmer cannot confirm another owner's application; coordinator cannot bypass worker acceptance; suspended users receive 403 ACCOUNT_SUSPENDED.
- Invalid date, wage, headcount, or missing safety fields return field errors.
- Kannada changes navigation/buttons/statuses/validation; missing keys fall back to English and log in development.
- Core forms are keyboard navigable and every input has label/error association.
- Unit/API tests cover score, distance, radius filtering (including boundary and mutual cases), overlap, transitions, capacity, and idempotency.

## 18. Implementation phases

Phase 0: monorepo, strict TypeScript, Docker MongoDB, env example, shared schemas/enums/i18n, seed.

Phase 1: registration/login/me, JWT middleware, guards, profiles, consent, search-radius settings, auth/profile UI.

Phase 2: taxonomy, request CRUD/state transitions, list/detail, Find Work filters, farmer dashboard, locale switch.

Phase 3: radius-filtered matching, applications, invitations, transactional bookings, capacity/overlap/idempotency, calendars, notifications.

Phase 4: groups, assignments, coordinator UI, reports, audit log, safety acknowledgement.

Phase 5: unit/API/UI/Playwright tests, accessibility, rate limits, structured logs, fresh-clone verification, demo script.

## 19. OpenCode instructions

Use this PRD as source of truth in the current repository. Preserve useful assets and document deviations in IMPLEMENTATION_NOTES.md. Implement in order: auth/profile -> request creation -> discovery/matching -> applications/booking -> coordinator groups -> safety/reporting.

Required scripts: npm run dev; npm run dev:web; npm run dev:api; npm run db:up; npm run db:seed; npm run test; npm run test:e2e; npm run lint; npm run build.

Required .env.example:

~~~text
MONGODB_URI=mongodb://localhost:27017/krishilink
JWT_SECRET=replace-for-local-development
WEB_ORIGIN=http://localhost:5173
API_PORT=4000
DEFAULT_TIMEZONE=Asia/Kolkata
DEFAULT_SEARCH_RADIUS_KM=15
MAX_SEARCH_RADIUS_KM=100
VITE_API_BASE_URL=http://localhost:4000/api/v1
VITE_DEMO_MODE=true
~~~

README must include Windows PowerShell and macOS/Linux setup: install Node 20+ and Docker; copy .env.example to .env; npm install; npm run db:up; npm run db:seed; npm run dev. Add OpenAPI JSON or equivalent endpoint docs. Do not hardcode credentials in normal code paths. Before completion run lint, typecheck, tests, build, seed, and the documented journey. Record deviations and command results in IMPLEMENTATION_NOTES.md.

## 20. Definition of done

A fresh clone runs from setup; seed creates demo accounts/data; farmer, worker, and coordinator flows work end to end; Kannada and English cover core screens; nearby search defaults to 15 km for farmers, workers, and coordinators and is adjustable in Settings and per request; adult consent, ownership, capacity, overlap, and idempotency are enforced server-side; no real personal data or paid integration is required; tests, lint, typecheck, and build pass; and notes list deviations and limitations.

## 21. Demo walkthrough

Start MongoDB, seed, and open Kannada. Sign in as farmer, open coffee request, show matches and slots. In a second browser context sign in as worker, apply, then confirm from farmer. Attempt the intentional overlapping worker to show the conflict response. Sign in as coordinator, open group request, propose/accept/confirm a worker, and show capacity. Open Settings and widen the search radius from 15 km to 25 km to show a farther worker appear, then open Calendar and Safety/Support, switch English, and run acceptance tests.