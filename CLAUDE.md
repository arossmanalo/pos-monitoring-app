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
- Machine run time (2026-12-24): the daily report draws `src/ui/MachineUseGrid.tsx` from `loadMachineUse` and the copied `src/domain/machineUse.ts` and `shopHours.ts`. The opening hours, the gap limit and whether real-time sync is on come from the cloud's `settings` rows; a setting the tablet never changed has no row, so the POS's default is used. The POS's promos are not shown here yet: reading their `orders` columns fails until `supabase/schema.sql` is run again.
- `src/state/account.tsx` keeps the refresh token in `expo-secure-store`; `useCloudData` loads a screen's data on focus and on pull-to-refresh.
- Live updates: `src/cloud/LiveChanges.ts` keeps a Supabase Realtime socket (plain WebSocket, Phoenix protocol) subscribed to `postgres_changes` on the shop tables and uses each event only as a "something changed" signal. `src/state/live.tsx` runs it while signed in with the app in front; `useCloudData` reloads the open screen about 1.5 s after a burst of changes, after a reconnect, and on resume. It counts as live only after Supabase's `system` ok for the subscription. It needs the `supabase_realtime` publication block at the end of the POS repo's `supabase/schema.sql`; without it the link retries with growing waits and Home says live updates are paused.
- Checks: `npm run check` (typecheck, lint, tests). On this PC PowerShell blocks `npm`; use `npm.cmd`.

## Cloud setup

- The cloud tables, Row Level Security and the `order_balances` view live in the POS repo's `supabase/schema.sql`; setup steps are in its `docs/developer-guide.md` › Cloud upload. Members of `public.cloud_members` have a role: `uploader` (the tablet) or `viewer` (the owner, read only).
- `.env` (git-ignored) holds `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (the publishable key), the same values as the POS. Never put the service-role or secret key in this app.

## Building the APK

- Same recipe as the POS (long paths on this PC): `robocopy` the project to `D:\lmon` (exclude the top-level `android`, `.git`, `.expo`), `npx expo prebuild --platform android --no-install --clean` there, add `externalNativeBuild { cmake { buildStagingDirectory "D:/cm" } }` inside `android {}` of `android/app/build.gradle`, set `org.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1536m -Dfile.encoding=UTF-8`, and build with `TMP`/`TEMP`/`GRADLE_OPTS` pointing at `D:\gtmp` and `-Pkotlin.compiler.execution.strategy=in-process`.
- Release signing: `plugins/withReleaseSigning.js` signs with `android/keystore.properties` when it exists. The key lives in `signing/` (git-ignored): copy `signing/monitor-release.keystore` and `signing/keystore.properties` into the build copy's `android/` before `assembleRelease`. Back the `signing/` folder up somewhere safe: an update signed with any other key will not install over the app on the owner's phone.
- `.env` is bundled into the release APK, so build with it present; the APK then needs no Metro.
- Keep finished APKs in `apk/` (git-ignored), never in `dist/`: `eas update` empties `dist/` when it exports.

## Updating the app (EAS Update)

- Over-the-air updates come from EAS project `@arossmanalo/pos-monitoring-app` on channel `production` (`updates` in `app.json`, with `expo-channel-name` in `requestHeaders` because the APK is built locally). The app checks when it opens and runs a downloaded update from the next start. About this app at the bottom of Home (`src/ui/AppUpdates.tsx`) shows the running update, and Check for updates applies a new one at once.
- JavaScript-only changes: run checks, commit, then from the project folder in bash load `.env` and publish: `set -a; . ./.env; set +a` then `npx eas-cli@latest update --channel production --environment production --platform android --message "<what changed>"`. `eas update` does not read `.env` by itself; check the export in `dist/` contains the Supabase URL, or the update ships with no cloud setup. It bundles the working tree, so publish only committed, checked code.
- Native changes (a new native package, `app.json` plugins or permissions, an Expo SDK upgrade) need a new APK: bump `version` in `app.json` first. `runtimeVersion` follows it (`appVersion` policy), so old APKs never get JavaScript they cannot run.
