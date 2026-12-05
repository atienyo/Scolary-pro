# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

**ScolarPay Pro** is a SaaS app that manages school tuition payments for French-speaking West African schools (default: Côte d'Ivoire, currency XOF/FCFA). It covers the cashier counter, student enrollment, fee plans paid in installments ("tranches"), overdue tracking, receipts and parent reminders. It is a single-page app built with React 19, TypeScript and Vite. Supabase provides the database, auth, storage and realtime, and the app is deployed on Vercel. **All UI text, comments and log messages are in French.** Keep new code in French too.

## Commands

```bash
npm run dev       # Vite dev server
npm run build     # tsc -b && vite build  (type-check is part of the build)
npm run lint      # oxlint (config: .oxlintrc.json)
npm run preview   # serve dist/
npx tsc -b        # type-check only (app, vite config, and api/ via tsconfig.api.json)
npx vercel dev    # Vite + the /api serverless functions (needed to exercise Moneroo locally)
```

There is no test framework and there are no tests.

Supabase credentials go in `.env` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (see `.env.example`). On Vercel the client also accepts `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `_PUBLISHABLE_KEY`, created by the Vercel ↔ Supabase integration (`envPrefix` in `vite.config.ts`, selection in `src/lib/supabase.ts`). The server-only variables `MONEROO_SECRET_KEY`, `MONEROO_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` and `BREVO_SENDER_NAME` live in Vercel env settings and must never be prefixed `VITE_`. `supabase_schema.sql`, then `supabase_moneroo.sql`, then `supabase_multi_ecoles.sql`, then `supabase_niveaux.sql`, then `supabase_cachet.sql`, then `supabase_storage.sql`, then `supabase_roles.sql`, are run manually in the Supabase SQL Editor. There is no migration tooling. `supabase_schema.sql` enables RLS but creates **no** policy: never add a `USING (true)` policy there, it would expose every school's data.

## Architecture

### State and routing live entirely in `src/App.tsx`
There is no router and no state library. `App.tsx` owns the four domain collections (`schoolConfig`, `feePlans`, `students`, `payments`) and passes them to views as props. A `currentTab` string (`dashboard`, `cashier`, `students`, `overdue`, `overdue-critical`, `fees`, `settings`) decides which view renders. Views never write data themselves. They call handlers like `onPaymentSuccess` and `onSaveStudent`, which are defined in `App.tsx`. `vercel.json` rewrites every path to `index.html`.

### Dual-mode persistence: Supabase optional, localStorage always
`src/lib/supabase.ts` exports `supabase = null` when the env vars are missing or still hold placeholders. Every service checks for this and falls back to local behavior. When editing a service, keep both paths working.
- **Data:** state starts from localStorage (`scolarpay_school_config`, `scolarpay_fee_plans`, `scolarpay_students`, `scolarpay_payments`). If Supabase is configured, it is refreshed from Supabase on mount. `useEffect`s write every change back to localStorage.
- **Multi-school (tenant) scoping:** after login, `App.tsx` calls `supabaseService.ensureMySchool()` (RPC `ensure_my_school`), which returns the user's school and creates it on first login. `schoolId` is `null` in demo/local mode, and nothing is sent to Supabase then. Every `supabaseService` method takes `schoolId`, filters on `school_id` and writes `school_id` explicitly. Remote data is loaded once `schoolId` is known, and logout clears the localStorage cache.
- **Writes:** students, fee plans and settings update React state first, then write without blocking. A failed write returns `{ ok: false, error }` and `App.tsx` shows it in a red banner (`errorNotice`). Cashier payments are **not** optimistic: `handlePaymentSuccess` gets the receipt number, inserts, and returns the saved payment or `null`. `CashierView` only shows the receipt when the save succeeded.
- **Auth (`authService`):** in local mode, any email/password signs in. The "demo" button on the landing page creates an in-memory user. With Supabase, `full_name` and `role` come from `user_metadata`, and `role` defaults to `DIRECTOR`.
- **Storage (`storageService`):** uploads go to the buckets `school-assets` (`logos/`, `stamps/`) and `student-avatars` (`avatars/`). If an upload fails, it silently falls back to a base64 data URL.
- **Realtime (`realtimeService`):** one channel per school (`filter: school_id=eq.<id>`) listens to `postgres_changes` on all four tables. `App.tsx` handles payment inserts, student inserts, fee plan changes and school config changes, and deduplicates by `id`, `receiptNumber` or `matricule`. The handlers for student update and delete exist but `App.tsx` does not use them.

### Data model ↔ database mapping
The TypeScript interfaces in `src/types/index.ts` map **1:1 to Postgres columns with quoted camelCase names** (`"firstName"`, `"classId"`, …). Objects are upserted as-is and nothing converts field names. Adding a field to a type therefore needs a matching quoted-camelCase column in `supabase_schema.sql`. `installments` and `optionalFees` are JSONB. `payments.timestamp` is an ISO string stored as TEXT. Upsert conflict keys: `id` for most tables, `classId` for `fee_plans`.

`supabase_multi_ecoles.sql` replaces the public RLS policies of `supabase_schema.sql`. Tables `schools` and `school_members` link users to schools, and every data table has a `school_id` (default `current_school_id()`). Policies allow access only when `is_school_member(school_id)`. The anon key can read nothing. `payments` allows SELECT and INSERT only, so a receipt cannot be edited or deleted from the app. Uniqueness is per school: `fee_plans` PK is `(school_id, "classId")` (upsert conflict key `school_id,classId`), and `(school_id, matricule)` and `(school_id, "receiptNumber")` are unique. `school_config.id` equals the school id.

### Roles and receipt cancellation (`supabase_roles.sql`)
The role comes from `school_members.role`, returned by `ensure_my_school`. It is never chosen in the UI: the header has no role switcher, sign-up always creates a DIRECTOR, and `App.tsx` derives `currentRole` from the membership (`CASHIER` until it is known; `currentUser.role` only in demo/local mode). `src/utils/permissions.ts` (`can`, `canOpenTab`) mirrors the database rules:
- **DIRECTOR**: everything, including the `team` tab (`TeamView`) and school settings.
- **BURSAR**: fee plans, student deletion, receipt cancellation.
- **CASHIER**: cashier counter, creating and editing students.
The database enforces the same rules with `has_school_role` in the RLS policies. Hiding a button is never the protection. The director invites staff by e-mail (`invite_member`). On first login, `ensure_my_school` makes an invited user (confirmed e-mail only) join that school instead of creating a new one. If that user had already signed in before being invited, the empty school created for them then (sole member, no students, payments or invitations) is deleted at the next login so that they join the inviting school. A school that holds data is never deleted, and the invitation then stays pending. The team is managed through the RPCs `list_school_team`, `update_member_role`, `remove_member` and `revoke_invitation`. A school always keeps at least one director.

A receipt is never deleted or edited. `cancel_payment` (DIRECTOR or BURSAR, reason of at least 5 characters) inserts a **cancellation notice**: a `payments` row with a negative amount, `"cancelsPaymentId"` pointing at the original, `"cancelReason"`, and a number `ANN-<year>-000001` from its own counter (`cancellation_counters`), so `REC-` numbers stay gapless. The RLS insert policy only accepts positive payments without cancellation fields, so notices go only through the RPC. `getEffectivePayments` (formatters) leaves out cancelled receipts and their notices from student balances. Cash reports and the daily register keep both rows: the notice reduces the cash on its own day. `PaymentStatusTag` labels them in payment lists, and `ReceiptModal` / the PDF show the « ANNULÉ » mark.

### Financial engine: `calculateStudentFinancials` in `src/utils/formatters.ts`
This function holds the core business logic. The dashboard, overdue view, sidebar badges, cashier, receipts and CSV exports all use it, so a change here affects every screen. Its main rules:
- **Plan matching fallback chain:** exact `classId`, then normalized class name (`normalizeClassName` handles "5ème", "5e", "Cinquième" and similar), then a fuzzy prefix/substring match, then the same `level`, then the first plan, then a hardcoded default plan.
- **Discount:** `discountPercentage` applies to the tuition and to each installment.
- **Optional fees:** amounts come from the matched plan's `optionalFeeAmounts` (JSONB column on `fee_plans`, edited in `FeeSettingsView`), falling back to uniform 25 000, canteen 90 000 and transport 75 000 (`getOptionalFeeAmounts` in `src/utils/levels.ts`). They are added to `totalDue` but not to any installment.
- **Payment allocation:** payments are spread FIFO across installments in plan order. `installmentTarget` on a payment is only a label and does not affect allocation.
- **Status thresholds:** an installment is overdue from its due date onward. More than 7 days overdue is `CRITICAL`, 1 to 7 days is `LATE`. "Due soon" means 0 to 3 days before the due date.
- **Reference date:** `getEffectiveReferenceDate` moves "today" into the fee-plan year when the system clock is earlier than every installment due date.
- **Date parsing:** `parseSafeDate` accepts ISO, DD/MM/YYYY, 2-digit years and similar formats. Use it instead of `new Date(str)` for user-entered dates.

### School levels
`SchoolLevel` is `MATERNELLE`, `PRIMAIRE`, `COLLEGE` or `LYCEE`. Labels, ranges, colours and the default tuition for a new class live in `SCHOOL_LEVELS` (`src/utils/levels.ts`). Use `getLevelLabel` / `getLevelInfo` instead of comparing with `'COLLEGE'`. `normalizeClassName` also maps « Petite / Moyenne / Grande section » to `ps` / `ms` / `gs`.

### Outputs
Receipts, exports and messages are all generated in the browser:
- `pdfService`: receipt PDF built with jsPDF, jspdf-autotable and a QR code.
- `exportUtils`: CSV files with a UTF-8 BOM so Excel shows accents correctly.
- `notificationService`: opens `wa.me` / `sms:` links. Local phone numbers with 10 digits get the `225` prefix.

Wave, Orange Money and MTN MoMo selected at the counter are **recorded manually**. The only gateway is Moneroo (see below).

### Staff invitation e-mail (`api/team/invite-email.ts`)
`TeamView` records the invitation with the RPC `invite_member`, then calls `POST /api/team/invite-email` with the Supabase token. The server checks that the caller is DIRECTOR or ADMIN of the school and that a pending invitation exists for that address, then sends a French e-mail through the Brevo transactional API (`BREVO_API_KEY`, sender `BREVO_SENDER_EMAIL`). Without these variables it answers 503 `not_configured` and the WhatsApp / « Copier le message » buttons remain the fallback. Supabase Auth e-mails (confirmation, password reset…) go through Brevo SMTP, configured in the Supabase dashboard, with French templates.

The e-mail button and the WhatsApp message link to `/#invitation=<email>` (`src/utils/invitationLink.ts`; the fragment is never sent to the server). `App.tsx` then opens the sign-up form with that address filled in. If another account is signed in on that browser (typically the director), it shows a screen offering to sign out first.

### Moneroo online payments (`api/`)
Vercel functions written with the Web signature (`export async function POST(request: Request)`). Shared code lives in `api/_lib/`; the `_` prefix keeps it from becoming an endpoint. Relative imports need a `.js` extension (ESM, `module: nodenext`). The design follows `izisaas mobile money skills/`.
- **Flow:** in `CashierView`, the method `MONEROO` opens `MonerooCheckoutModal`. It calls `POST /api/moneroo/initialize`, which requires the Supabase access token as `Authorization: Bearer`. The server re-reads the student and school from the database, inserts an `online_payments` row as `pending` **before** calling Moneroo, and returns `checkoutUrl`. The cashier shares it by QR code or WhatsApp.
- **Confirmation:** `POST /api/moneroo/webhook` checks the HMAC over the raw body, deduplicates through `processed_events`, then re-queries Moneroo's verify API. `GET /api/moneroo/status?ref=` also re-queries Moneroo while a row is pending, so a payment is still recorded when the webhook never arrives. Both paths call `settleOnlinePayment` in `api/_lib/onlinePayments.ts`, which rejects a wrong amount or currency.
- **Idempotency:** the receipt id is derived from the row (`pay-mnr-<uuid>`, `REC-MNR-…`) and inserted with `ON CONFLICT DO NOTHING` *before* the guarded `pending → completed` update. This is the only place where the server writes to `payments`. The client just merges the record (`mergeIncomingPayment` in `App.tsx`, via realtime or polling) and must **not** call `supabaseService.addPayment` for it.
- **Public return page:** `main.tsx` renders `PaymentReturnView` alone, without `App`, for `/paiement/retour?ref=`. The query params Moneroo appends are never trusted.
- **Limits:** XOF only (the server refuses other currencies), one Moneroo account per deployment, no BYOK. `online_payments` and `processed_events` have RLS enabled with no policy, so only the service role can read them.

### Client-generated identifiers
IDs are built in the browser: `pay-<uuid>`, `std-<uuid>`, `MAT-…`, and `inst-…`. Receipt numbers come from the RPC `next_receipt_number` (counter per school and year, table `receipt_counters`): `REC-2026-000001`. In local mode, `CashierView` uses a provisional `REC-<year>-L<base36 time>`. Moneroo receipts stay `REC-MNR-…`, and the server copies `school_id` from `online_payments`.

### Styling
`src/index.css` defines the design tokens (CSS variables) and the app layout classes. `src/components/LandingPage.css` covers the public landing page. Most component styling is written as inline `style={{…}}` objects. Icons come from `lucide-react`.

## Other directories

- `scratch/` (gitignored): one-off Node `.cjs` scripts that **wipe all Supabase data** and reset `school_config`. They are destructive, so don't run them without being asked.
- `.agents/mcp_config.json` (gitignored): Supabase MCP server config.
- `izisaas mobile money skills/`: reference docs and example adapters for Stripe, Moneroo, Bictorys and PayTech. It is not part of the build. Moneroo is implemented in `api/`. For another provider, reuse the pattern in `api/_lib/onlinePayments.ts`.
- `supabase_cachet.sql` adds the `school_config` column `"stampUrl"` (stamp image printed on receipts and in the PDF). Run it after `supabase_multi_ecoles.sql`. Until it is run, `saveSchoolConfig` saves the other fields and reports that the stamp was not saved.
- `supabase_storage.sql` creates the two Storage buckets and restricts uploads, replacements and deletions to the folder `<school id>/…` of a school the user belongs to (function `owns_storage_folder`). Reading stays public through the file URL.
