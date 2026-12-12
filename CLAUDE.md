# Experiments

A personal habit-experiment app. Each experiment is a 65-day trial of one habit on chosen days of the week. The app tracks a sliding average of consistency and, on day 65, asks the user to keep or drop the habit.

The source of truth for every screen, style and number is `design/prototype.dc.html` (the Version 2 prototype). When anything here or in the docs is unclear, match the prototype.

## Stack

- Vite + React + TypeScript, installed as a PWA (vite-plugin-pwa). Phone-first, 390 px wide layout.
- Supabase: Postgres, email one-time-code sign-in, Storage, Edge Functions, pg_cron.
- Hosting: Cloudflare Pages from the `main` branch. Build `npm run build`, output `dist/`.
- Voice: OpenRouter, called only from a Supabase Edge Function. Never put an API key in client code.
- Tests: Vitest.

## Rules that must not drift

- **Schedule:** an experiment is due on a set of days of the week (`schedule_days`, 0 = Sunday). No other schedule types.
- **Trial:** always 65 days. Day 1 is `start_date`. The day ends at 12 am local time (the user's `profiles.timezone`). Store days as plain dates, never UTC timestamps.
- **Day status:** a scheduled day is `done` if logged yes, `missed` if logged no, `missed` if it's in the past with no log, and `pending` if it's today with no log. Pending never counts as a miss.
- **Sliding window:** the last 7 *scheduled* days that are resolved (done or missed), never the last 7 calendar days.
- **Tiers:** New = fewer than 7 resolved scheduled days. Otherwise, counting misses in the window: Inconsistent > 3, Semimature 2 to 3, Mature ≤ 1.
- **Showing numbers:** a New habit shows "n/7 tracked", never a percentage. Others show the window percentage.
- **No backfill, with one grace period:** a late log or photo never turns a past missed day into done, except that until 12 pm a check-in habit's *blank* yesterday can still be logged (`canLogYesterday()` in `consistency.ts`; the user's choice, Dec 8). A logged "no" never changes, nothing older than yesterday can be logged, and picture habits are left out. Grace logs are marked "logged next morning" (from `logs.logged_at`).
- **Day 65:** logging yes on the last day opens the celebration. After the decision, tracking stops.
- **Limit:** at most 3 new experiments started per calendar week (Monday start). Counted on the day an experiment was created (`experiments.created_at`), so starting one over isn't a new start.

## Code structure

- `src/lib/consistency.ts` holds all the maths: occasions, status, analyze, tiers, scheduleLabel, nextDue. It must not import React or Supabase, and must not read the clock: every function takes `today` as an argument. Every number on screen comes from here.
- `src/store.ts` is the only module that reads or writes data. Screens call the store, never Supabase directly.
- `src/lib/reminder.ts` holds the reminder rules. The Edge Functions use copies of `consistency.ts`, `reminder.ts`, `decision.ts` and `voice.ts` in `supabase/functions/_shared/`: run `npm run shared` after changing any of them (a test fails if they drift).
- Keep the last-loaded data in IndexedDB so the app opens offline. Queue offline writes and send them on the next open.

## Look

- Colours: ground `#DAD4C8`, card `#EDE9E0`, cream `#F3F0E9`, green `#2F7A4B`, dark green `#245A3A`, text green `#2E5A2B`, accent red `#96371C`, miss orange `#E0875A`, ink `#2B2A26`, secondary text `#5D5A52`, rule `#C9C2B3`.
- Type: Poppins for everything; Fraunces only for numbers and the italic empty-state and "Why" lines.
- Tap targets at least 44 px. Respect `prefers-reduced-motion`. Copy the prototype's animations and their timings.
- Icons are inline stroke SVGs as in the prototype. No emoji in the UI.

## Deliberate differences from the prototype

Keep these; don't "fix" them back to the prototype.

- **Create screen:** the voice (mic) button is in the bottom bar, a 56 px round button to the right of "Start experiment" (like the bell on Home), so it sits under the thumb. The prototype's "Say it and the form fills itself in." card at the top is removed.
- **Voice (step 6), the user's choice:** tap the mic to start, tap again to stop (not hold-to-talk); it stops by itself at 60 s. While recording, the mic button turns accent red `#96371C`, its icon becomes a stop square, a soft red ring pulses out from it (`micPulse` in `index.css`; no pulse under reduced motion, still red), and a "Listening… 0:12" timer shows beside it. Same behaviour on Create, Log and Decide.
- **Step 8 additions (not in the prototype):** an "Offline" pill at the top of every screen, with "· 2 changes saved on this phone" when writes are waiting; a dark toast at the top when a save fails while online (Retry) or the server refuses one (OK, then the app reloads the server's copy); an "A new version of the app is ready" toast with Later and Update (vite-plugin-pwa prompt mode); and an "Export all my data" button at the end of Analysis that opens the share sheet with a JSON file. They sit at the top so they never cover the sticky bars or the bell dial.
- **Step 7, picture habits (no prototype screens; follows design/picture-tracking.md):** Picture is selectable on New Experiment with a "Photos a day" stepper (1–6). Decided with the user on Nov 11: the target is fixed once the experiment starts, and Check-in habits don't take photos. A Home row shows a camera button and "2/3 photos"; the Log screen for a picture habit is `PhotoLog` (camera in the sticky bar, today's photos, Upload photos, note and mic, no Yes/No); "Upload photos" goes through the review sheet (`PhotoReview`); Analysis gets a photo totals line, a Photos grid of day collages (missed days with an orange edge and "2/3"), and "Notes and photos"; tapping a day opens `PhotoDay` (swipe the photos, a visible delete button that asks once). The camera closes after each shot (a file input with `capture`), unlike the spec's "camera stays open". The seed is unchanged (the spec's picture seed was for the canvas).
- **The photo rule:** a photo counts toward its day only if it was taken that day *and* added to the app that same day (`photos.added_on`), so a late upload is kept but never turns a miss into done. `consistency.ts` `dayLog()` is the one place that decides a day for both habit kinds.
- **Edit screen (Dec 8, the user's request):** a pencil button at the top right of Analysis (hidden after the decision) opens `Edit`, styled like New Experiment: title, days, where, why, then "Keep my history" or "Start over at day 1", and "Remove experiment" (asks once, deletes the row, which cascades to logs, photo rows and the decision, then the photo files). Rewording keeps the history. Changing the days always starts over, because the days decide which past days counted and rescoring them would be backfill. Starting over only moves `start_date` to today: earlier logs and photos stay saved but stop counting, and today's log is kept. Analysis then shows a "Before you started over" section with those earlier totals and notes (`earlierLogs()` in `consistency.ts`), so the user can see what didn't work. The tracking kind and photo target still can't change.
- **Yesterday section on Home (grace period):** before noon, a "Yesterday" section above Today lists check-in habits whose scheduled yesterday is blank, each with x and check buttons. Analysis shows "· logged next morning" on those notes and a count in the trend card header.
- **Dec 11 tweaks (the user's requests):** every screen starts higher than the prototype (`TOP` and `TOP_HEADING` in `ui.tsx`, 16 px and 24 px plus the safe area, not 48 to 56 px), because the installed app already sits below the status bar. Titles on Home wrap onto a second line; they are never cut off with "…". Pressing Log it, Start experiment, Keep it or Drop it while the mic is on (or still sorting) stops the recording, waits for the form to fill, then does the action (`useAfterVoice` in `voice.tsx`); if voice fails, the action doesn't run and the screen stays open with the message.
- **Sign-in screen:** not in the prototype. Email, then the code from the email, styled like Welcome. It remembers the email and step, so coming back from Mail lands on the code box.
- **Start links:** `?screen=home|welcome|setup|create|log|analysis|celebrate|decide` (plus `&firstRun=1`, `&newUser=1`, `&dial=1`) open a canvas frame on the seed data, in memory only. They never reach Supabase or the offline copy.

## Working style

- Run `npm test` before saying a step is done. Add a test for every rule you touch.
- Test on the deployed `pages.dev` URL on an iPhone for anything involving notifications, the microphone or installing.
- Keep `HANDOFF.md` fully up to date (the user's request, Dec 11): what's live, open items and decisions. Update it in the same change as the work.
- Docs in `design/`: `system-design.md`, `picture-tracking.md`, `deployment-plan.md`. Where they disagree, `deployment-plan.md` wins, then the prototype.
