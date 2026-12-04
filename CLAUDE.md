# Laundry shop monitor

Owner-only, read-only Android app for our family laundry shop. It signs in to the shop's Supabase project and shows what the counter tablet (the POS, repo https://github.com/arossmanalo/Machine-Integrated-Point-of-Sale-System) uploads: today's sales and orders, unpaid balances, the machine log with runs without an order, and the daily report. Nothing is ever written to the cloud from here.

## Working rules

- Commit after each milestone and push to `origin` (https://github.com/arossmanalo/pos-monitoring-app).
- No Claude author or co-author lines in commits.

## The app

- Expo SDK 58 (React Native 0.88), TypeScript strict, Expo Router with routes in `src/app/`. Android only. Same look as the POS: `src/ui/theme.ts` (calm slate, one blue accent, IBM Plex Sans).
- `src/domain/`: copies of the POS's pure rules (dates in Manila time, money in centavos, payments, statuses, reports, `dailyReport.ts`, a cut-down `machinePolicy.ts`) with their tests. When the POS changes one of these, copy it again; do not let them drift.
- `src/cloud/`: `SupabaseReader.ts` (plain `fetch` to Supabase Auth and PostgREST, every list read in pages of 1000, the most Supabase returns), `rows.ts` (zod schemas of the cloud columns used), `CloudAccount.ts` (session, renewal, and the `cloud_members` check that refuses accounts not let in).
- `src/data/shopData.ts`: the queries each screen needs, and `assembleDay`, which turns cloud rows into the POS daily report. Amount paid and balance are summed from `payments`; the unpaid list reads the `order_balances` view.
- `src/state/account.tsx` keeps the refresh token in `expo-secure-store`; `useCloudData` loads a screen's data on focus and on pull-to-refresh.
- Checks: `npm run check` (typecheck, lint, tests). On this PC PowerShell blocks `npm`; use `npm.cmd`.

## Cloud setup

- The cloud tables, Row Level Security and the `order_balances` view live in the POS repo's `supabase/schema.sql`; setup steps are in its `docs/developer-guide.md` › Cloud upload. Members of `public.cloud_members` have a role: `uploader` (the tablet) or `viewer` (the owner, read only).
- `.env` (git-ignored) holds `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (the publishable key), the same values as the POS. Never put the service-role or secret key in this app.
