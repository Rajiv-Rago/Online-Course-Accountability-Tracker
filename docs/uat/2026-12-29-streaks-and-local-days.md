# UAT: streaks, freezes, daily goal and local study days

Commit tested: b531ad958e9b2ccde1c514348079fed53c20e1ef   Model: claude-sonnet-5-6

Stack `uat-streaks` (disposable Supabase and `next dev`), incognito preview tab, browser time
zone Asia/Manila, tested about 05:55-06:10 UTC on 2026-12-29. "DB" below means a read or
setup change in the disposable database.

## Results

| # | Scenario | Result | Evidence |
|---|----------|--------|----------|
| 1 | Daily goal shows on progress and dashboard | Pass | Set 45: progress "0% (0m/45m)", dashboard Today's Plan "45m". |
| 2 | Same streak everywhere, +1 after 20 minutes | Pass | Alex 3 on progress, dashboard, achievements (3/7); 4 on all three after logging 20m; leaderboard "4d" and Blair's view of Alex's buddy page "4". The leaderboard is empty without a buddy, so it was checked only after logging. |
| 3 | Freeze success | Pass | Blair, yesterday's session removed in DB: current 0, longest 2. After the freeze: current 3, balance 0, 28 Dec shown in the freeze colour, button disabled. |
| 4 | Freeze refusals | Pass | "No streak freezes remaining" (balance set to 0 in DB with the dialog open), "Yesterday already counts toward your streak" (Alex, balance stayed 1), "There is no streak to save" (Casey, stayed 1). No frozen row added for Blair. With 0 shown on load the button is only disabled, with no explanation. |
| 5 | Local day for a timer session | Pass | Honolulu profile, UTC 29 Dec: timer session stored with study date 28 Dec, "Today" on progress, calendar and heatmap light 28 Dec, heatmap click lists "Course A 1 min". |
| 6 | Manual sessions: today, past date, edit, delete | Pass | Double-clicking save made one session. Logging 30m for yesterday: streak 1 to 2. Edit to 10m: streak 1. Deleting today's 20m: streak 0. Daily totals and course hours and modules matched at each step. |
| 7 | Delete a course with sessions | Pass | After deleting: 27 Dec 30m and 28 Dec 31m kept, streak 2; heatmap still shows 30m on 27 Dec. 5m on another course: today 36m. |
| 8 | Casey can't see Alex | Pass | Alex's buddy URL: "Not connected with this user"; leaderboard empty. With Casey's token the REST API returned `[]` for Alex's daily_stats, study_sessions, freeze balance, profile, courses and achievements; `refresh_study_day` and `refresh_local_daily_stats` denied. |
| 9 | New user sees streak 0 and 1 freeze | Pass | Progress after onboarding: current 0, longest 0, freezes 1. |
| 10 | Themes and narrow layout on progress | Pass | Light and dark (system setting) and 375px: no horizontal overflow. See finding 2. |

Console errors and failed requests: repeated realtime WebSocket handshake 500s (expected, the
stack leaves realtime out); page 500s in finding 1; one profile save 500 in finding 4.

## Findings

Findings 1-5 appear to predate this change (the lines checked are not part of it); 6 is in the freeze flow.

1. [high] Course detail, course edit and course analysis pages crash
   Steps: create a course, or open `/courses/<id>`, `/courses/<id>/edit` or `/analysis/<id>`.
   Expected: the page. Actual: blank page, HTTP 500, "An unsupported type was passed to
   use(): [object Object]". Evidence: app log for all three; `use(params)` in the three
   `page.tsx` files, on Next 14 where `params` is not a promise. Not checked on a production build.
2. [low] Daily goal bar looks full at 0%
   Steps: open progress with nothing studied today. Expected: an empty bar. Actual: a full
   teal bar (the track colour); at 60% the fill is yellow over a teal track.
3. [low] Dashboard date follows the browser, not the profile time zone
   Steps: profile Honolulu, browser Manila. Expected: Monday, 28 December. Actual: "Tuesday,
   December 29, 2026" above a "Good evening" greeting that does follow the profile. The log
   form's date picker also labels 29 Dec "Today" (correctly disabled). Manual sessions are
   stamped 12:00 UTC, so a session logged minutes earlier showed "18h ago".
4. [low] Validation errors show as raw schema text
   Steps: save a daily goal over 480 in settings. Actual: a JSON array of the Zod error on
   screen and a 500. Onboarding similarly shows "Array must contain at least 1 element(s)".
5. [low] Time zone selector is blank for zones missing from its list
   Steps: onboard with a browser in Asia/Manila, open profile settings. Expected: the zone
   study days use. Actual: an empty selector. Saving other fields keeps Asia/Manila.
6. [low] Freeze count stays stale after a refusal
   Steps: open the freeze dialog, let the balance drop to 0 elsewhere, confirm. Actual: the
   correct message, but the page still shows 1 freeze until reloaded. (The hook refreshes
   only on success; this one is part of the freeze feature.)

## Not tested

- Monthly freeze grant and the cap of 2 (needs a month to pass).
- Exactly 14 against 15 minutes (10 did not count, 20 did).
- The "session saved, with a warning" path (no safe way to fail a later step from the browser).
- A timer session running across local midnight.
- Notifications list, mark read and reminders; course status changes.
- AI generation, email, push, live updates, avatar upload.
