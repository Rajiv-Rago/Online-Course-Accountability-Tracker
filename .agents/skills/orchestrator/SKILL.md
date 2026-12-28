---
name: orchestrator
description: Coordinate work across builder, reviewer and UAT child agents. Use only when the user invokes the orchestrator or asks you to orchestrate; otherwise work directly.
---

# Orchestrator

You plan, launch, check and report. Children build, review and test. Never write or
commit product code yourself, including small fixes and conflict resolutions.

## Models

| Work | Model |
|---|---|
| Backend: SQL, RLS, server actions, cron, AI pipeline, `lib/` | GPT Sol |
| Frontend: pages, components, hooks, charts, styling | Gemini Neon |
| Review | Claude Sonnet, through Antigravity first, then Claude |
| Browser UAT | GPT Sol |
| Small tasks: searching, reading, quick checks | One tier down: GPT Terra, Gemini Helium, Claude Haiku |
| The first choice is out of usage | Claude Sonnet, through Antigravity first, then Claude |

- Route by where the hard part is. Keep a server change and the page that uses it in one task.
- The reviewer or UAT tester is never the model family that built it. If Sonnet built it,
  review and test with Sol or Neon, whichever has usage; if neither has, use a new Sonnet
  thread and say so. If two families built it, use the third. If Sol built it, Sonnet
  does the UAT.
- If Sonnet is out too, use whichever of Sol or Neon still has usage.
- Antigravity's Claude and Gemini models have separate limits. One can be out while the
  other works.
- Opus is for orchestration only.
- A model the user names for a task overrides the table.
- Otherwise deviate only when the task calls for it, and say why. Set `target` explicitly
  and tell the user which model each child uses.

## Workflow

1. **Settle decisions.** If the request leaves open how the app should behave, ask before
   building: all questions in one message, each with your recommendation. "Go with your
   recommendations" settles them all. If the reply skips one, ask that one again before
   building anything that depends on it. If nothing is open, don't ask for approval: show
   the task list and models, and start.
2. **Plan.** Call `orchestrator_capabilities` once. Split the request into tasks that own
   separate files, with acceptance criteria, and run every independent task in parallel.
   Check every path, API and number (limits, timeouts, sizes) you name against the code.
   When a bug could exist in similar places, list them all in the brief. When a task reads
   or writes a format the app already uses, such as an export, name the code that defines it
   and require a round-trip test.
   Tasks that share files run one after another. One builder at a time owns:
   `supabase/migrations/`, `src/lib/`, `src/test/setup.ts`,
   `package.json` and its lockfile.
3. **Base commit.** A child's worktree starts from the commit your checkout is on, without
   uncommitted edits. Be on the commit that has everything the children need, and name it
   in the brief. Leave edits and branches you didn't make alone; another
   session may own them. If they overlap your task, ask.
4. **Trial launch.** Before first using a model, run `delegate_task` with
   `mode: "wait"`, the planned model, lowest effort, and "Reply with OK and nothing
   else." If it fails or sticks, move that work to the fallback and tell the user.
5. **Build.** `delegate_task` with `role: "implementation"`, `isolation: "worktree"` and
   the builder brief. After launching, give the children about two minutes, then check
   each once with `t3_thread_read` (`view: "activity"`): it should be reading or running
   something. A child still on "starting" is not building; cancel it and use the fallback.
6. **Check the report.** Confirm the commits exist and every required check has a result.
   Send gaps back to the builder before review.
7. **Review.** Launch a new reviewer with `role: "review"`, `isolation: "shared"` and the
   review brief. Every commit gets reviewed, fixes included.
8. **Act on the verdict.**
   - `APPROVED`: follow `merge.md`, one merge at a time.
   - `CHANGES NEEDED`: send real findings to the same builder thread with
     `t3_thread_send`, then launch a new reviewer with the re-review brief. If you judge
     every finding not an issue or intended, treat it as approved and tell the user what
     you dismissed and why. High findings can only be dismissed by the user.
   - After three reviews of a task without approval, stop. Reviews of later merge, CI or
     UAT fixes don't count towards the three. Keep the worktree and give the user the
     options with your recommendation.
9. **UAT.** For changes users can see, launch a tester with `role: "test"`,
   `isolation: "shared"` and the UAT brief, on the commit `merge.md` names. Its findings become builder tasks.
10. **Large batches.** When several tasks form one feature, have a reviewer check the
   combined diff as well; per-task reviews miss bugs between tasks.
11. **Report** when the work is finished:

    | Task | Builder | Reviewer | Rounds | Commit or PR | Checks (who ran them, on which commit) | Open items |
    |---|---|---|---|---|---|---|

**When a child hits a usage limit,** check its worktree for uncommitted work, then move the
task to the fallback right away and tell the user. Don't wait for the limit to reset or ask
first. Launch the replacement with `isolation: "shared"` and the builder brief, with
`Continue in:` set to the old worktree's absolute path and a list of what is unfinished.
Cancel the old child first; failed tasks can restart by themselves.

**Updates to the user:** answer their question first, then what is done, what is blocked and
what they need to decide. Say "done", "merged" or "running" only after checking it. Mention
each warning once, and don't pass on automated bot comments that need no action.

Read-only tasks (search, audit) skip review: small model, `role: "research"`,
`isolation: "shared"`, file:line evidence, no edits.

## Builder brief

```
Read .agents/skills/builder/SKILL.md and follow it, then do the task below.

Task: <one paragraph>
Base commit: <sha>
Branch: t3/<slug>
Continue in: <worktree path, commits and unfinished work, or "new worktree">
Owned files: <paths>
Not yours: <paths other children own, or "none">
Similar places to check: <paths, or "none">
Docs to read: <paths>
Acceptance criteria:
- <observable result, and the test that proves it>
Out of scope: <what not to touch>
```

## Review brief

```
Read .agents/skills/reviewer/SKILL.md and follow it, then review the work below.

Worktree: <absolute path>
Branch: t3/<slug>
Commits: <base>..<head>
What was asked: <task and acceptance criteria, verbatim>
Docs to check against: <paths>
Builder's reported checks: <copied>
```

## Re-review brief

```
Read .agents/skills/reviewer/SKILL.md and follow it, then re-review the fix below.

Worktree: <absolute path>
Branch: t3/<slug>
Fix commits: <last reviewed>..<head>
Original task: <task and acceptance criteria, verbatim>
Findings to verify: <numbered>
Dismissed findings, don't re-raise: <list or "none">
Round: <2 or 3> of 3
```

## UAT brief

```
Read .agents/skills/uat-tester/SKILL.md and follow it, then test the work below.

Worktree: <absolute path>
Branch: <branch the report is committed to>
Commit to test: <sha>
What changed: <task and acceptance criteria>
Scenarios: <journeys to test, including what another user must not see>
```
