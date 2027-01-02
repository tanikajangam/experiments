# Handoff: where this project stands

Last updated 2027-01-02. Written so a new Claude Code session (a different account) can pick this up. Read `CLAUDE.md` first: it has the rules, the look and every deliberate difference from the prototype. This file covers what `CLAUDE.md` doesn't: what's deployed, how to operate it, what's unfinished, and how the owner likes to work.

This repo is public. Nothing secret or personal belongs in this file or anywhere else in the repo.

## What it is

"Tanki's Experiments": a phone-first PWA for 65-day habit trials. Built step by step from `design/deployment-plan.md` (Steps 1–8). All eight steps are built, pushed and live.

- Live site: https://experiments-dob.pages.dev (Cloudflare Pages project "experiments", builds from `main`)
- Repo: `tanikajangam/experiments`
- Everything described here is live.
- Tests: 298 passing (`npm test`).

## Live since Jan 1

- **The title in the Yesterday section opens the habit's page**, like the titles under Today, so its history and the edit pencil can be reached from there. Before, only the round buttons could be tapped. Test in `src/grace.test.tsx`. Not tried on a phone yet.
- **The trial ends on its last scheduled day.** A rule change. Before: the celebration, the red "Final day" on Home and "Ready to decide" were all tied to day 65 itself, so a habit whose day 65 isn't one of its days never got the celebration, and waited until day 66 for "Ready to decide". Now they follow `lastScheduledDay()` in `consistency.ts`: the last day on or before day 65 that is due, by the schedule that applied then. Logging it (yes or no) ends the trial at once; a yes opens the celebration (`writeLog()`, `addPhotos()`). Left blank, the trial still runs to the end of day 65, as before. A habit due on day 65 behaves exactly as it did. Not changed: "Day 63/65" still shows the real day number after an early finish. The grace-period log in `logYesterday()` celebrates on the same day, and that day's log can be changed or cleared until the decision, like day 65's. Once the trial has ended, Edit no longer changes the days (a new due day before day 65 would reopen it); the other fields still save. Changing the days late in a trial so that none is left before day 65 ends it on the last day already logged, with no celebration.
- **Day 65's log can be fixed that day.** Before: a log on day 65 ended the trial at once and could not be changed or cleared. After: until the decision is made, and only while it is still day 65, the log can be changed or cleared from Analysis ("Edit today's log" under the Decide button). `finalOpen` in `consistency.ts`; `writeLog` and `clearLog` in `store.ts`. Not tried on a phone.
- **Editing a past day's note (built as suggested, not asked for by the owner).** On Analysis, tapping a note under Notes or Day by day opens it with Cancel and Save note (`NoteText` in `src/screens/NoteEdit.tsx`, `store.editNote()`). Only the words change: yes or no, the number, the target and the "logged next day" mark stay. A note the log needs can't be emptied (`noteRequired()`). Not offered after the decision, for days with only a number, or under "Before you started over". No migration and no function to deploy. Not tried on a phone. Changing the answer itself is still undecided: open item 1.
- **Every note on Analysis (Jan 2).** Under the 3 most recent notes of a check-in or picture habit, a row "All 17 notes" opens the full list in place, newest first (`a.allNotes`), and reads "Latest 3 notes" to close it. No row with 3 notes or fewer, or on a Metric. Notes in the full list can be edited like the others. On the seed data it shows at `?screen=analysis&id=retainer` (the seed's retainer habit has five made-up notes for this; the prototype's has none). No migration and no function to deploy. Not tried on a phone.
- **Day 65 logged from Yesterday.** A yes for a blank day 65, logged the next day from the Yesterday section, now opens the celebration like a same-day yes (`logYesterday()` returns `celebrate`; test in `src/grace.test.tsx`). Not covered: a picture habit whose day 65 photos are added the next day. `addPhotos()` only celebrates when the last day is today, so that case still returns to the picture page's caller without the celebration.
- **Log open across midnight.** Log now keeps the day it was opened for (`nav.logDay` in `App.tsx`). Sent after midnight, a blank day is saved as that day's grace log (marked "logged next day") with a toast saying so; a day that already had a log, or one older than yesterday, is left alone and the toast says why. Before, the log went to the new day, or was dropped with no message when the habit wasn't due then. Tests in `src/midnight.test.tsx`. Not changed: the picture page, which still follows today. A yes for day 65 sent after midnight opens the celebration too. Not tried on a phone.

## Live since Dec 30

- **Picture habits are in the Yesterday section.** A missed photo had no row there. A photo added the next day now counts. No migration and no function to deploy (`remind` only asks about today). No past day changed: every photo so far was added on its own day. Not tried on a phone yet.
- **An x on picture habits in the Yesterday section**, to say no with a note and clear the row. No migration. Not tried on a phone yet.
- **"Export all my data" moved** from every Analysis screen to the bottom of Home.

## Live since Dec 28

- **Save note on the picture page.** As soon as a note is typed, or once today's photos are all in, the big button is "Save note", with a round camera button beside it for extra photos. No migration and no function to deploy. Not tried on a phone yet.
- **Ombre goes down as well as up, with a staircase instead of four boxes.** See `CLAUDE.md` for what it does. No migration: going down is a stop below the start, which the `0005` rule already allows. The Edge Functions weren't redeployed and don't need it: they never read the target. Not tried on a phone yet: dragging the two numbers, tapping their arrows, and whether tapping a number opens the keyboard.

## Live since Dec 26

Reasons are in `design/ombre-and-home.md`.

- **Every logged number shows.** "Day by day" left out days with a number but no note, and "Before you started over" never showed numbers. Both fixed.
- **Picture page prompt.** The camera on Home now opens the picture page first: photos left, the habit's system, and the question to answer in the note.
- **Ombre:** a Metric with a rising target.
- **Home:** Today grouped by time of day, with headings on the page's background. No dropdowns (the user's choice, Dec 26), so the four tiers are always open.
- **Decimals.** They did not work: the field dropped the point, so typing 2.5 logged 25. Check earlier numbers that look ten times too big.
- **"Where?" is now "What's your system?"** Old answers are kept in the same column.
- **The n/3 counter** was right, except for an experiment started offline at the end of one week and saved in the next, which counted in the wrong week. Fixed.

**Ombre decisions (the builder's, for the owner to confirm):**

1. Below target still counts as done. The number has never changed the score (Dec 15), and this keeps it so.
2. The target goes up after a number of days *at target*, not after a number of calendar days, so a bad week never makes it harder.
3. A miss, a blank or a number on the wrong side of the target holds it. It never moves back. Beating the target counts as one day.
4. Each log keeps the target it was made with. Changing the numbers applies from the first day not logged yet.
5. "Start over at day 1" puts the target back to its first number.
6. It starts as 1, up by 1, after 7 days at target, stopping at 5 (no limit until Dec 28). All four can be changed, decimals too, except that days are whole.
7. A check-in or Metric can become an Ombre in Edit, and an Ombre can go back to a plain Metric.

Migration `0005` was applied on Dec 26 (three empty columns). Without it the app hides Ombre and time of day (`loadExperiments()` in `backend.ts`). The number 0004 is skipped on purpose, for other unfinished work.

Optional, not done: redeploy `transcribe`, so voice listens for a system instead of a place. `remind` still needs its earlier redeploy.

## Live since Dec 15

The rules are in `CLAUDE.md`, the reasons in `design/metric-and-schedule.md`.

- **Metric habits:** a check-in plus one number, for new experiments and for a running check-in, without restarting.
- **Changing the days keeps the history.**
- **The x and the check on Home open Log**, which needs a note, or the number for a Metric.

Migration `0003` was applied on Dec 15 in the SQL Editor, before the app went live. **Still to do:** redeploy the `remind` function (needs `npx supabase login` in a real terminal). The deployed one ignores `past_schedules`, which is harmless: it only asks about today, and today always follows the current days.

## Built after the plan (all live)

These were requested in conversation on Dec 8 and are described in `CLAUDE.md`:

- **Edit screen:** pencil on Analysis. Reword, change days (keeps the history since Dec 15), start over at day 1, or remove. Starting over keeps old logs and doesn't use a weekly start (the limit counts `experiments.created_at`).
- **"Before you started over"** section on Analysis (`earlierLogs()` in `consistency.ts`).
- **Grace period:** until the end of the next day (until 12 pm before Dec 24), a blank yesterday can be logged (picture habits too since Dec 30) from a "Yesterday" section on Home (`canLogYesterday()`), marked "logged next day" from `logs.logged_at`.

Requested on Dec 11, also live (see "Dec 11 tweaks" in `CLAUDE.md`):

- **Screens start higher:** `TOP` and `TOP_HEADING` in `src/ui.tsx`. Checked in a browser at phone size only; the owner may want it adjusted after seeing it on the iPhone. The photo day page (`PhotoDay`) was missed then and uses `TOP` since Jan 1.
- **Home titles wrap** onto a second line, never cut off with "…".
- **The main button finishes a voice recording first:** Log it, Start experiment, Keep it and Drop it stop the mic, wait for the form to fill, then act (`useAfterVoice` in `src/voice.tsx`).

## Open items

0. **A picture habit reported missing from Today, Evening (Dec 30, open).** The owner says one isn't there on the phone. Drawing Home from the real saved rows shows it, so the cause isn't in the data or the live code. Waiting for a screenshot.
1. **Grace period for already-logged days (undecided).** The owner asked whether a previous log can be edited. Today only a *blank* yesterday can be logged. Offered: also allow changing yesterday's answer and note. No answer yet; ask before building.
2. **Mic permission asks every time on iPhone.** An iOS limit for home-screen apps. Offered: keep the mic stream for 5 minutes after a recording (the orange dot stays on meanwhile). No answer yet. See `release()` in `src/voice.tsx`.
3. **Voice on the phone.** It failed with "402" on Dec 8 because the OpenRouter balance, shared with the owner's other projects, had run out. Credit was added and a test call passed. Not yet confirmed on the phone. If it fails with 402 again, the balance is empty again. The owner decided on Dec 11 to keep the existing OpenRouter key; an optional safeguard is a spending limit on that key in OpenRouter.
4. **Phone checks never reported back:** a reminder notification arriving; first photo on a picture habit (then count `photos` rows and `storage.objects`); portrait photo rotation; EXIF dates on the upload review sheet; the Yesterday section on the phone (the owner tried it in a local simulation on Dec 11 and approved it); airplane-mode logging.
5. **Habit rules were reset on Dec 8.** Three habits were renamed to smaller rules and restarted at day 1; their earlier logs are kept in the database. A backup from before the reset is in `backups/` on the original machine (gitignored, not in the repo).

## How to operate it

**Local setup.** `npm install`, then copy `.env.example` to `.env.local` and fill in the two public values (Supabase URL and publishable key). `.env.local` is gitignored. Never print its contents: read single values with `grep`, never `source` or `cat` it.

**Commands.**

| Command | What it does |
|---|---|
| `npm run dev` | Local dev server |
| `npm test` | All tests (run before calling anything done) |
| `npm run build` | Typecheck and build to `dist/` |
| `npm run shared` | Copy the four rule files into `supabase/functions/_shared/` (a test fails if they drift) |

**Preview links.** `?screen=home|welcome|setup|create|log|analysis|celebrate|decide` open screens on seed data, in memory only. Add `&more=1` for every tracking type with times of day. Use these for visual checks; they never touch real data.

**Supabase.** One project holds the database, auth, Storage bucket `photos`, and two Edge Functions. Another app of the owner's shares the same project under `sb_`-prefixed names: leave those alone.

- The project ref is in the Supabase dashboard URL. Pass it as `--project-ref <ref>` or `--remote=<ref>`.
- CLI login: run `npx supabase login` in a real Terminal window (it fails without a TTY). macOS will ask for the Mac login password to let the CLI read its token from the keychain.
- Read-only query: `npx supabase db query --remote=<ref> --read-only "select ..."`. Writes need `--yes`.
- Deploy a function: `npx supabase functions deploy <name> --project-ref <ref> --no-verify-jwt --use-api --yes`. Redeploy `remind` whenever `consistency.ts` or `reminder.ts` changes (after `npm run shared`).
- Function logs: the Management API endpoint `GET /v1/projects/<ref>/analytics/endpoints/logs` (ClickHouse SQL, one `logs` table, `source = 'function_edge_logs'`, at most 24 hours per query, about a day of retention on this plan).
- Migrations `0001` to `0003` and `0005` in `supabase/migrations/` are applied (`0003` on Dec 15, `0005` on Dec 26). `src/migrations.test.ts` runs them all on an in-process Postgres.
- **Migration `0006` (`logs.logged_on`) is not applied yet** (added Jan 1, waiting for the owner to run it). It adds one empty date column. The app sends the phone's own day with each new log, so a log made on time but sent after midnight (offline queue, app closed) is no longer marked "logged next day"; before, the mark came only from `logged_at`, the server's arrival time. Until `0006` is run the app works as before: `loadExperiments()` steps back to the `0005` columns and logs go without `logged_on`. Rows without it (all earlier logs) are still read from `logged_at`, so no existing mark changes. No function to deploy. Not tried on a phone. `supabase/remind-cron.sql` is a template with a placeholder secret; the live cron job has the real one.

**Secrets live only in:** Supabase Edge Function secrets (OpenRouter key, VAPID private key, cron secret), Cloudflare Pages variables (public values only), and GitHub repo secrets for the weekly keep-awake workflow. Never put the Supabase secret key, the OpenRouter key or the VAPID private key in client code, `.env` files that ship, or Cloudflare.

## Where things are

- `src/lib/consistency.ts`: every rule and number. Pure, takes `today` as an argument.
- `src/store.ts`: the only module that reads or writes data. Optimistic state, an ordered idempotent op queue, an IndexedDB snapshot for offline.
- `src/lib/backend.ts`, `supabaseBackend.ts`, `rows.ts`: the server interface, its Supabase implementation, and row mapping.
- `src/screens/`: one file per screen. `src/photos.tsx` and `src/voice.tsx`: shared pieces.
- `src/test/fakes.ts`: fake backend and cache for store tests.
- `supabase/functions/remind` and `transcribe`: the reminder sender and the voice function.
- `design/`: `deployment-plan.md` wins over `system-design.md` and `picture-tracking.md`, then the prototype.

## Simulating a time of day

To let the owner try something that depends on the clock, make a throwaway HTML page in the repo root (keep it out of git with `.git/info/exclude`) that replaces `window.Date` with a shifted one, sets the URL to `?screen=home` so the app runs in memory only, imports `/src/main.tsx`, then calls `store.reset({ experiments: [...] })` after a short delay. Serve it with `npm run dev` and open it in their browser. This was used for the grace period at 9 am.

## Gotchas learned the hard way

- A load without a confirmed session returns an empty list (RLS), which would wipe the offline copy. The store checks the session before every load; keep that.
- Changing an experiment's days must never rescore the past: go through `changeDays()`, which keeps the old days in `pastSchedules`, and ask `isDue()` about a day instead of reading `scheduleDays`.
- `weeklyStarts` must count the creation day, not `startDate`, or every restart uses a weekly slot.
- A local preview can serve an old build from its service worker. Use a fresh browser context when checking visually.
- Prettier and ESLint are not set up for this repo; don't reformat files.
- macOS `say` produces no usable audio in a sandbox; test voice with a real clip.

## How the owner works

- Not a developer by trade here: explain in plain language, say what a thing does before how.
- **Commit or push only when they say "push".** They say it each time. Scan staged changes for secrets first.
- Git author must stay as configured in the repo (their GitHub-linked address). Never override it.
- Keep this file current: update it in the same change whenever something ships, a decision is made or an open item closes.
- Ask before anything that deletes data. On Dec 8 old logs were deleted during a reset and had to be restored from a backup: export first, and prefer changes that keep history.
- Rule changes are theirs to make. Recommend one option, say what it costs, then build what they choose.
- They test on an iPhone from the live URL, with the app installed to the home screen.
- They sometimes ask for coaching on their habits from their own data. Query the database read-only, separate "logged no" from "never logged", and suggest smaller rules over stricter ones.
