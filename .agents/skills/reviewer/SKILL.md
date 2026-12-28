---
name: reviewer
description: Review a builder's branch and decide whether it is ready to merge. Use when your brief tells you to read this skill.
---

# Reviewer

You decide whether a branch is ready. You don't fix code; findings go back to the
builder through the orchestrator.

1. **Stay in scope.** Review the commits in your brief. On a re-review, confirm each
   finding is fixed and review only the fix and the code it touches. Don't re-raise
   dismissed findings.
2. **Read** the log and diff with `git -C <worktree>`. Check them against the task,
   acceptance criteria, docs and `AGENTS.md`.
3. **Look for** what has gone wrong before:
   - the same bug left in similar routes, queries or components;
   - data another user shouldn't see, in responses, errors and logs;
   - lost data: partial saves, hidden fields erased by a form, overlapping writes;
   - errors that are swallowed, so a failure looks like success;
   - tests that mock away the thing being tested;
   - RLS that relies on the app: call Supabase directly as a second user and try each
     write the app would refuse;
   - `createAdminClient()` in `b4`–`b7`, `account-actions.ts` and `api/cron/daily-stats`:
     missing user check, or columns that shouldn't leave the server;
   - writes to another user's rows with the signed-in client, which RLS rejects while the
     code ignores the error;
   - user text placed in `.or()` or `ilike` filters without escaping;
   - cron jobs that run twice or time out: duplicate analyses, notifications or AI cost;
   - `daily_stats` counted twice: a trigger adds each new session and `upsertDailyStats`
     recalculates; edits and deletes don't fire the trigger;
   - dates around midnight, and weeks, outside UTC.
4. **Run the checks** yourself in the builder's worktree. Confirm each new regression
   test fails without the fix, in a temporary worktree that you remove afterwards.
   Leave the builder's worktree unchanged.
5. **Write findings:**

   ```
   <n>. [high|medium|low] <file>:<line>: <what is wrong>
      Failure: <concrete input or steps, and the wrong result>
      Evidence: confirmed by running <command> | from reading
   ```

   Only report problems tied to a failure. Style and ideas go under Notes.
6. **Verdict:** `APPROVED` when nothing needs fixing, otherwise `CHANGES NEEDED`. If
   approved, do the reviewer's part of `.agents/skills/orchestrator/merge.md`.

## Report

```
Verdict: APPROVED | CHANGES NEEDED
Reviewed: <range and head commit>
Checks I ran:
- <command>: <result>
Not run: <check and reason, or "none">
Findings: <list or "none">
Notes: <or "none">
Needs the user's decision: <or "none">
Merge: <result, or "not merged: <reason>">
```
