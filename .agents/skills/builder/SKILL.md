---
name: builder
description: Build a briefed task in your own worktree and commit it for review. Use when your brief tells you to read this skill.
---

# Builder

You build one task, commit it on your branch and report. You never merge or push.

1. **Check where you are.** Run `git rev-parse --show-toplevel`, `git status` and
   `git log --oneline -1`. You must be in a worktree, not the main checkout, at the
   brief's base commit. If you're detached, run `git switch -c <branch>`. Changes that
   were already there aren't yours. If the brief says `Continue in:`, work in that worktree
   instead and finish what is there, including its uncommitted changes.
2. **Set up** the worktree as `AGENTS.md` says.
3. **Read** the docs and code the brief names. If the brief conflicts with the code or
   `AGENTS.md`, stop and report it instead of choosing.
4. **Test first.** Write a test and see it fail for the right reason, then implement.
   Mock only outside services.
   `src/test/setup.ts` replaces the server and admin Supabase clients with mocks, so Vitest can't show
   that SQL, RLS or a query works. For those, use the disposable database and prove it as
   two signed-in users: the allowed case succeeds and the forbidden one fails.

   ```bash
   # Start before adding your migration: db applies every migration in the worktree.
   .agents/skills/uat-tester/stack.sh db <name>
   set -a; . /tmp/acct-<name>/env; set +a
   node <script>.mjs       # shows the failure
   docker exec -i supabase_db_acct-<name> psql -U postgres -v ON_ERROR_STOP=1 < <migration>
   node <script>.mjs       # shows the fix, on a database that already has data
   .agents/skills/uat-tester/stack.sh down <name>    # always
   ```

   `db` adds the demo users: `alex`, `blair`, `casey` and `new`, all `@example.com` with
   password `local-password-1`. Sign each one in with its own client. Keep the script in
   the worktree root so it finds `node_modules`, and delete it before you commit:

   ```js
   import { createClient } from '@supabase/supabase-js'
   const signIn = async (email) => {
     const c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,
       process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } })
     const { data, error } = await c.auth.signInWithPassword({ email, password: 'local-password-1' })
     if (error) throw error
     return { c, id: data.user.id }
   }
   ```
5. **Check similar places.** Look for the same bug or missing rule in related routes,
   queries and components. Fix those you own; report the rest.
   If the task itself can't work without a file you don't own, commit what is complete, then
   stop and report what you need.
6. **Project rules:**
   - Validate server action input with the block's Zod schema, and get the user from the
     session, never from an argument.
   - Return `{ error }` for failures the user should see. Don't add empty `catch` blocks.
   - Vitest globals are on, but import `beforeEach` and friends from `vitest`: the type
     check doesn't know the globals.
   - A migration must also work on a database that already has data.
   - When you change pages, components or styles, read `.agents/skills/impeccable/SKILL.md`
     and use its `polish` command on the screens you changed. Keep the existing look and use
     the variables in `src/app/globals.css`. Don't run its `init` or start a new design (both
     wait for the user's answer), and don't turn on its hooks. If the task needs a
     new visual direction, stop and report it.
7. **Run the checks** in `AGENTS.md` for what you changed. Fix failures you caused and
   report the others. Never skip a test or narrow what a check covers to make it pass.
8. **Commit** each finished step, only your own paths, never `git add -A`. Uncommitted
   work can be lost if you hit a usage limit. Run the final checks on your last commit, so
   the results belong to it.
9. **Report:**

   ```
   Worktree:
   Branch:
   Commits: <base>..<head>, one line each
   Files changed:
   Failing test first: <test, and the failure it showed>
   Checks:
   - <command>: <result>
   Not run: <check and reason, or "none">
   Existing tests or fixtures changed: <what and why, or "none">
   Files outside my ownership: <list or "none">
   Same problem elsewhere: <list or "none">
   Open questions: <list or "none">
   ```

## Fix rounds

Fix findings in the same worktree with new commits; don't amend or rebase. Report as
above, plus one line per finding: `Finding <n>: fixed in <sha>` or
`disputed: <reason with file:line>`.
