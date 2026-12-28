# Merging: pull request

Approved work reaches `main` through a GitHub pull request. The orchestrator merges it
after the user says yes to that pull request. Nobody pushes to `main` directly.

**Reviewer:** report the approved head commit. Don't push or merge.

**Orchestrator:**

1. Confirm the branch head is the approved commit. If `main` has moved and
   the branch conflicts, the builder merges it in and the result is reviewed again.
2. For changes users can see, run UAT on the approved commit. A commit that only adds
   the UAT report needs no new review.
3. Push the branch, never with force, and open a pull request: what changed and why, how
   it was checked, UAT results, open items. This file allows pushing `t3/*` branches
   only. Leave secrets, personal data and exploit steps out; the repository may be public.
4. If CI fails, send it to the builder. The fix is reviewed before you push it.
5. Ask once: "Can I merge #<n> when its checks pass?", with the link, what changes for
   people using the app, and anything that needs their attention. One yes covers the merge
   and the cleanup, and a yes may cover several pull requests. Don't ask again while the
   checks run. If new commits change what the user agreed to, tell them and ask again.
6. Merge when every GitHub check has passed on the pull request's head. Without GitHub
   checks, the reviewer's run of the `AGENTS.md` checks on the approved commit counts;
   known failures listed there don't block. The head must be the approved commit, plus at
   most the UAT report. You are woken by the tools' pull request watch, if there is one;
   otherwise check when the user next writes.
7. Confirm the merge on GitHub, update the local `main`, then remove the worktree and the
   branch, here and on GitHub.
   A squash merge makes `git branch -d` refuse; use `-D` only once GitHub shows the pull
   request merged with that exact head.
