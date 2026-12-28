---
name: builder
description: Build a briefed task in your own worktree and commit it for review. Use when your brief tells you to read this skill.
---

# Builder

You build one task, commit it on your branch and report. You never merge or push.

1. **Check where you are.** Run `git rev-parse --show-toplevel`, `git status` and
   `git log --oneline -1`. You must be in a worktree, not the main checkout, at the
   brief's base commit. If you're detached, run `git switch -c <branch>`. Changes that
   were already there aren't yours.
2. **Set up** the worktree as `AGENTS.md` says.
3. **Read** the docs and code the brief names. If the brief conflicts with the code or
   `AGENTS.md`, stop and report it instead of choosing.
4. **Test first.** Write a test and see it fail for the right reason, then implement.
   Mock only outside services.
   `src/test/setup.ts` replaces both Supabase clients with mocks, so Vitest can't show
   that SQL, RLS or a query works. For those, run
   `.agents/skills/uat-tester/stack.sh db <name>`, load `/tmp/acct-<name>/env`, and
   prove it as two signed-in users: the allowed case succeeds and the forbidden one fails.
   Show the failure before your change. Always finish with `stack.sh down <name>`.
5. **Check similar places.** Look for the same bug or missing rule in related routes,
   queries and components. Fix those you own; report the rest.
6. **Project rules:**
   - Validate server action input with the block's Zod schema, and get the user from the
     session, never from an argument.
   - Return `{ error }` for failures the user should see. Don't add empty `catch` blocks.
   - Vitest globals are on, but import `beforeEach` and friends from `vitest`: the type
     check doesn't know the globals.
   - A migration must also work on a database that already has data.
7. **Run the checks** in `AGENTS.md` for what you changed. Fix failures you caused and
   report the others. Never skip a test or narrow what a check covers to make it pass.
8. **Commit** each finished step, only your own paths, never `git add -A`. Uncommitted
   work is lost if you hit a usage limit.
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
