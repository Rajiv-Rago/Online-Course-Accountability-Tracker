# AGENTS.md

Course Accountability Tracker: learners log study sessions on online courses, keep streaks,
get AI risk analysis and compare progress with study buddies. Next.js 14 App Router,
TypeScript, Supabase (Postgres and Auth), Vercel AI SDK, Tailwind with shadcn/ui.

## Commands

```bash
npm ci
npm run dev                  # http://localhost:3001
npx tsc --noEmit
npm run lint
npm test                     # Vitest, everything
npx vitest run <file>        # one test file
npm run build                # needs the variables in .env.example; dummy values work
.agents/skills/uat-tester/stack.sh db <name>    # disposable Supabase for database tests
```

## Architecture

- `src/app/`: routes. `(app)` needs sign-in, `(auth)` is public, `(onboarding)` is the
  first-run wizard. `src/middleware.ts` enforces sign-in and onboarding.
- `src/blocks/b1-…b8-…`: one folder per feature (profile, courses, progress, AI analysis,
  dashboard, notifications, social, visualization), each with `actions/`, `components/`,
  `hooks/` and `lib/`. Blocks do import each other: b3 calls b7 for achievements, b4 calls
  b6 to send notifications. Check callers before changing an exported function.
- Reads and writes go through server actions; TanStack Query hooks call them. API routes
  are only for auth callbacks and cron jobs.
- Supabase clients in `src/lib/supabase/`: `client.ts` (browser), `server.ts` (server,
  acts as the signed-in user), `middleware.ts`, `admin.ts` (service role).
- AI: `src/lib/ai/` picks the provider and falls back to another on rate limits and
  outages. `b4-ai-analysis/lib/ai-pipeline.ts` runs from cron for every onboarded user.
- Cron jobs are listed in `vercel.json` and need `Authorization: Bearer $CRON_SECRET`.
- Shared types are in `src/lib/types/`: `as const` objects, not TypeScript enums.
  `@/` means `src/`.
- Styling uses the CSS variables in `src/app/globals.css`; support light and dark.

## Data and access

- Row-level security (RLS) limits each signed-in user to their own rows. It must hold by
  itself: anyone can call the Supabase API directly and skip the app's checks.
- `createAdminClient()` bypasses RLS. Code using it must check who is asking first, filter
  by user, and select only the columns it returns. Never import it into client code.
- Signed-in users can find each other by name or email and see display name and avatar.
  Only an accepted buddy also sees streak, weekly hours, active course count, last active
  time and shared achievements. Course titles, notes, email and webhook URLs stay
  private, as the app's privacy note promises.
- Every schema change is a new numbered file in `supabase/migrations/`. Never edit an
  existing one. A new table needs RLS and policies in the same migration.
- `npm run db:migrate` reruns every migration and fails on a database that has them. Don't
  run it, or anything else, against a hosted database unless the user approves that exact
  change in this chat.
- Supabase returns errors instead of throwing. Check `error` on every call.
- Daily stats, streaks, freezes and reminders use the user's profile time zone.
  Previously recorded study days keep their dates. Leaderboard and weekly report weeks use UTC.

## Rules

- Read the docs for the area you're changing first: `docs/blocks/` for a
  feature, `docs/DATABASE.md`, `docs/API_CONTRACTS.md`. They were written before the code, so where they disagree with
  it, say so instead of assuming either is right. If your change
  alters a documented rule, update the doc in the same commit.
- Never print or commit secrets, including test passwords for shared or live sites, or
  read `.env` files. `.env.example` lists the variables.
- Tests and agents never use real databases, AI providers, email or other outside services,
  unless the user approves that run. For a paid one, give the expected cost and try the
  cheapest option first.
- Ask the user before deleting data or making a change that is hard to undo. Say in plain
  words what will change and where, such as "the live site's database".
- Stop only processes you started, by process ID or stack name, never by a broad name match.

## Roles

Role skills are in `.agents/skills/` (`.claude/skills` links there).
Skills there are local copies managed outside this repository. Don't edit or commit them;
report problems with them instead. If a skill you're told to read is missing, say so.

- If your brief tells you to read a role skill, read it first and follow it.
- Use `orchestrator` only when the user invokes it or asks you to coordinate agents.
- Browser testing follows `uat-tester`, on a disposable stack.

## Git and worktrees

- Default branch: `main`. Commit finished work by path (`git add <paths>`),
  keeping unrelated changes out.
- Merging follows `.agents/skills/orchestrator/merge.md`. Don't push unless it or the
  user says to.
- New worktrees need: `npm ci`. There is no `.env` file, and none is needed: tests set
  their own values, and `stack.sh` writes its own.

## Verification

Run the checks for what you changed, in this order:

1. `npx vitest run <files you touched>`
2. `npx tsc --noEmit`
3. `npm run lint`
4. `npm test`
5. `npm run build`, when pages, their components, routes, config or dependencies changed:

   ```bash
   env NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=x \
     SUPABASE_SERVICE_ROLE_KEY=x CRON_SECRET=x NEXT_PUBLIC_APP_URL=http://localhost:3001 npm run build
   ```
6. A check on the disposable database, when SQL, RLS or an admin-client query changed

   ```bash
   .agents/skills/uat-tester/stack.sh db study-days
   (
     set -a
     source /tmp/acct-study-days/env
     set +a
     node scripts/check-study-days.mjs
   )
   .agents/skills/uat-tester/stack.sh down study-days
   ```

   To verify migration 00005 against the original schema and historical data:

   ```bash
   (
     set -e -o pipefail
     baseline=$(mktemp -d)
     git archive 995dd9f .agents/skills/uat-tester supabase/migrations | tar -x -C "$baseline"
     git -C "$baseline" init -q
     ln -s "$PWD/node_modules" "$baseline/node_modules"
     "$baseline/.agents/skills/uat-tester/stack.sh" db study-backfill
     trap '"$baseline/.agents/skills/uat-tester/stack.sh" down study-backfill' EXIT
     set -a
     source /tmp/acct-study-backfill/env
     set +a
     node scripts/check-study-days-backfill.mjs
   )
   ```

- Report each command with its real result and the commit it ran on. A check you didn't
  run is "not run", with the reason, never "passed".
- When you report on a running app, say which commit it runs.
- Don't pipe a check into another command in a way that hides its exit code.
- Known failures before your change: (measured 2026-12-28 at `ee38ccf`; remove each as it is fixed)
  - `npx tsc --noEmit` reports 119 errors, all in `*.test.*` files. Add none, and none
    outside tests.
  - `supabase/seed.sql` fails on a renamed column. Use
    `.agents/skills/uat-tester/stack.sh up <name>`, which has its own data.
  - `npm run test:e2e` expects port 3000 while the app uses 3001, and most of it is
    skipped without `E2E_USER_EMAIL` and `E2E_USER_PASSWORD`.
