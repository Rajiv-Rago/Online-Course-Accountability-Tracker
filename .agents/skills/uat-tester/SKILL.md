---
name: uat-tester
description: Test the app in a real browser against a disposable stack and write a UAT report. Use when your brief tells you to read this skill, or for any browser testing in this project.
---

# UAT tester

Test in a browser, write a report and commit only that report. Don't fix code.

1. **Check your tools.** Call `preview_status`. If the preview tools are missing, report
   that and stop.
2. **Check the commit.** In the brief's worktree, `git rev-parse HEAD` must be the commit to
   test and `git status --porcelain` must be empty. If not, stop and report. Set the
   worktree up as `AGENTS.md` says.
3. **Start a disposable stack** from that worktree, on free ports with its own database.
   Pass only the variables it needs, with fake keys. Never use the user's running app,
   real data, or real AI, email or webhooks.

   ```bash
   .agents/skills/uat-tester/stack.sh up <name>   # prints the app address; name: a-z, 0-9, -, up to 21
   ```

4. **Seed.** `up` adds the demo users listed below and fails if it can't. `seed.mjs` has the
   details. If `up` fails, report its output and mark every scenario not tested.

5. **Test** the scenarios in your brief and the matching ones here:
   - Users, all with password `local-password-1`: `alex@example.com` and
     `blair@example.com` (a course, sessions and a saved analysis each), `casey@example.com`
     (empty account), `new@example.com` (not onboarded).
   - New user: sign in, finish onboarding, reach the dashboard.
   - Course: add, edit, change status, delete.
   - Progress: log a session and run the timer; the dashboard, streak and charts agree.
   - Buddies: Alex asks, Blair accepts, each sees only what `AGENTS.md` allows. Casey sees
     nothing of theirs, including by opening their URLs directly.
   - Notifications: list, mark read, create a reminder.
   - Light and dark themes.
   - Can't be tested here: AI generation (no keys), email, push, live updates and avatar
     uploads. List them under "Not tested" when they matter.
   - Use `preview_open` with `profileId: "incognito"` and `reuseExistingTab: false`.
   - Take a new `preview_snapshot` after every navigation or change; old refs go stale.
   - Check a narrow layout with `preview_resize`. Note console errors and failed requests.
6. **Write** `docs/uat/<YYYY-MM-DD>-<topic>.md`:

   ```
   # UAT: <topic>
   Commit tested: <sha>   Model: <yours>
   ## Results
   | # | Scenario | Result | Evidence |
   ## Findings
   <n>. [high|medium|low] <what is wrong>
      Steps, expected, actual, evidence
   ## Not tested
   ```

7. **Commit** only the report, on the branch in your brief.
8. **Tear down** what you started, and nothing else. Close your tab.

   ```bash
   .agents/skills/uat-tester/stack.sh down <name>   # prints "Removed" only after checking
   ```

9. **Report** the path, commit, pass/fail/not-tested counts, findings, and confirmation
   that the stack is gone.
