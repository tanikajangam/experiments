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
- **No backfill, with one grace period:** a late log or photo never turns a past missed day into done, except that a check-in habit's *blank* yesterday can still be logged until the end of today, 12 am (`canLogYesterday()` in `consistency.ts`; the user's choice, Dec 24; it was until 12 pm before). Log keeps the date it was opened for, so passing midnight never moves a log to another day. A logged "no" never changes, nothing older than yesterday can be logged, and picture habits are left out. Grace logs are marked "logged next day" (from `logs.logged_at`).
- **Changing the days keeps the history (the user's choice, Dec 15):** `scheduleDays` is always the current schedule; `pastSchedules` (`[{until, days}]`) remembers the earlier ones, and `scheduleOn()` picks the one that applied on a given day. Past days keep their yes, no or blank-counts-as-missed. New days start today, or tomorrow if today is already logged (`newDaysStart()`). Starting over clears `pastSchedules`.
- **Metric habits:** a check-in plus one number, asked on days it was done (`logs.value`). `experiments.measure` is just its name, such as "# of job apps". The number never changes the score. A running check-in can become a Metric and keeps its days and logs; earlier days show "not recorded". Metric back to check-in isn't offered. There is deliberately no yes/no, 1 to 5 scale or unit (the user's choice, Dec 15).
- **Ombre habits (Dec 25, both ways since Dec 28, `experiments.ramp`):** a Metric with a target that moves: start, step, days at target before each step, stop. Stopping below the start is what makes it go down (`goesDown()`); `step` is always a positive size, and `down` only settles it when start and stop are equal. Stored as `tracking = 'metric'` plus `ramp`. The target never changes the score: yes is done, whatever the number. Only days that reach the target move it (`rampAt()`): at or over it going up, at or under it going down. A miss, a blank or a number on the wrong side holds it, and it never moves back. Each log keeps the target it was made with (`logs.target`), and new numbers start from the first day not logged yet (`changeRamp()`), so no past day changes. The form always asks for a stop; Ombres from before Dec 28 may have none (`max: null`) and can stay that way.
- **Numbers take decimals:** two at most, point or comma (`parseNumber()`).
- **Logging takes a note or a number (`logMissing()`):** a Metric yes needs its number (the note is optional); everything else needs a note. Nothing is prefilled.
- **Day 65:** logging yes on the last day opens the celebration. After the decision, tracking stops.
- **Limit:** at most 3 new experiments started per calendar week (Monday start). Counted on the day an experiment was created (`experiments.created_at`), so starting one over isn't a new start. If day 1 is earlier than `created_at` (it was started offline), day 1 is used. Removing an experiment gives its start back.

## Code structure

- `src/lib/consistency.ts` holds all the maths: occasions, status, analyze, tiers, scheduleLabel, nextDue. It must not import React or Supabase, and must not read the clock: every function takes `today` as an argument. Every number on screen comes from here.
- `src/lib/stairs.ts` lays out the Ombre staircase and works out the day it reaches its stop. Pure, like `consistency.ts`. Drawn by `src/screens/Stairs.tsx`.
- `src/store.ts` is the only module that reads or writes data. Screens call the store, never Supabase directly.
- `src/lib/reminder.ts` holds the reminder rules. The Edge Functions use copies of `consistency.ts`, `reminder.ts`, `decision.ts` and `voice.ts` in `supabase/functions/_shared/`: run `npm run shared` after changing any of them (a test fails if they drift).
- Keep the last-loaded data in IndexedDB so the app opens offline. Queue offline writes and send them on the next open.

## Look

- Colours: ground `#DAD4C8`, card `#EDE9E0`, cream `#F3F0E9`, green `#2F7A4B`, dark green `#245A3A`, text green `#2E5A2B`, accent red `#96371C`, miss orange `#E0875A`, ink `#2B2A26`, secondary text `#5D5A52`, rule `#C9C2B3`.
- Type: Poppins for everything; Fraunces only for numbers and the italic empty-state and "Why" lines.
- Tap targets at least 44 px. Respect `prefers-reduced-motion`. Copy the prototype's animations and their timings.
- **No gray explainer text (the user's request, Dec 15):** don't add small secondary-colour lines that explain a control or repeat what the screen already shows. They're usually redundant. Gray is for data (dates, counts) only.
- Icons are inline stroke SVGs as in the prototype. No emoji in the UI.

## Deliberate differences from the prototype

Keep these; don't "fix" them back to the prototype.

- **Create screen:** the voice (mic) button is in the bottom bar, a 56 px round button to the right of "Start experiment" (like the bell on Home), so it sits under the thumb. The prototype's "Say it and the form fills itself in." card at the top is removed.
- **Voice (step 6), the user's choice:** tap the mic to start, tap again to stop (not hold-to-talk); it stops by itself at 60 s. While recording, the mic button turns accent red `#96371C`, its icon becomes a stop square, a soft red ring pulses out from it (`micPulse` in `index.css`; no pulse under reduced motion, still red), and a "Listening… 0:12" timer shows beside it. Same behaviour on Create, Log and Decide.
- **Step 8 additions (not in the prototype):** an "Offline" pill at the top of every screen, with "· 2 changes saved on this phone" when writes are waiting; a dark toast at the top when a save fails while online (Retry) or the server refuses one (OK, then the app reloads the server's copy); an "A new version of the app is ready" toast with Later and Update (vite-plugin-pwa prompt mode); and an "Export all my data" button at the end of Analysis that opens the share sheet with a JSON file. They sit at the top so they never cover the sticky bars or the bell dial.
- **Step 7, picture habits (no prototype screens; follows design/picture-tracking.md):** Picture is selectable on New Experiment with a "Photos a day" stepper (1–6). Decided with the user on Nov 11: the target is fixed once the experiment starts, and Check-in habits don't take photos. A Home row shows a camera button and "2/3 photos"; the Log screen for a picture habit is `PhotoLog` (camera in the sticky bar, today's photos, Upload photos, note and mic, no Yes/No); "Upload photos" goes through the review sheet (`PhotoReview`); Analysis gets a photo totals line, a Photos grid of day collages (missed days with an orange edge and "2/3"), and "Notes and photos"; tapping a day opens `PhotoDay` (swipe the photos, a visible delete button that asks once). The camera closes after each shot (a file input with `capture`), unlike the spec's "camera stays open". The seed is unchanged (the spec's picture seed was for the canvas).
- **The photo rule:** a photo counts toward its day only if it was taken that day *and* added to the app that same day (`photos.added_on`), so a late upload is kept but never turns a miss into done. `consistency.ts` `dayLog()` is the one place that decides a day for both habit kinds.
- **Edit screen (Dec 8, the user's request):** a pencil button at the top right of Analysis (hidden after the decision) opens `Edit`, styled like New Experiment: title, days, system, why, then "Keep my history" or "Start over at day 1", and "Remove experiment" (asks once, deletes the row, which cascades to logs, photo rows and the decision, then the photo files). Rewording and changing the days both keep the history; only "Start over at day 1" restarts (until Dec 15, changing the days forced a restart). Starting over only moves `start_date` to today: earlier logs and photos stay saved but stop counting, and today's log is kept. Analysis then shows a "Before you started over" section with those earlier totals and notes (`earlierLogs()` in `consistency.ts`), so the user can see what didn't work. A check-in can become a Metric here; no other change of tracking kind, and the photo target still can't change.
- **Yesterday section on Home (grace period):** a "Yesterday" section above Today lists check-in habits whose scheduled yesterday is blank, each with x and check buttons that open Log for yesterday (as of that day). Analysis shows "· logged next day" on those notes and a count in the trend card header.
- **Dec 11 tweaks (the user's requests):** every screen starts higher than the prototype (`TOP` and `TOP_HEADING` in `ui.tsx`, 16 px and 24 px plus the safe area, not 48 to 56 px), because the installed app already sits below the status bar. Titles on Home wrap onto a second line; they are never cut off with "…". Pressing Log it, Start experiment, Keep it or Drop it while the mic is on (or still sorting) stops the recording, waits for the form to fill, then does the action (`useAfterVoice` in `voice.tsx`); if voice fails, the action doesn't run and the screen stays open with the message.
- **The x and the check on Home open Log (Dec 15, the user's request):** one tap was too easy. Both open the same screen as "Log today" with that answer picked, and it logs only once the note or the number is there. The prototype's one-tap check is gone, and so is the "one more tap" row on the Metric canvas.
- **Metric screens (Dec 15, from the user's Metric canvas, see `design/metric-and-schedule.md`):** `MeasureField` on New Experiment and Edit, the number on Log, and a measure card plus "Day by day" on Analysis (`src/screens/Measure.tsx`; numbers from `measureStats()`).
- **Dec 25 changes (the user's requests, see `design/ombre-and-home.md`):** Today is grouped by time of day (`experiments.time_of_day`, picked under "When?"), each group a heading on the page's background over its own card (`groupByTime()`); with no times set it's one plain list. Nothing on Home opens or closes: no dropdowns (the user's choice, Dec 26). "Where?" is now "What's your system?", saved in the same `where_note`, and shown under the title on Analysis and the picture page. The camera on a Home row opens the picture page, not the camera, so how many photos and what to note are seen first. "Day by day" and "Before you started over" list days with only a number.
- **The Ombre staircase (Dec 28, the user's design with Claude, matches the newer prototype on the canvas, not `prototype.dc.html`):** one card replaces the four boxes on New Experiment and Edit: Go up or Go down, a stair per target, a number at each end to drag, tap or type, and "Up by" and "After days at target" under it. It says the day it gets there, or how far it gets by day 65 in red. Past 10 stairs the "Day 12" labels go. Analysis shows the same stairs filled in. For an Ombre only, Analysis has no "Sliding average over time" chart (it looked like the number's own chart) and its three phases go from light to dark green. Going down, the words are "At most 3" and "2 · max 3". On Log the target replaces "Last time".
- **Save note on the picture page (Dec 28, the user's request):** the sticky bar is "Take a photo" until there's a note typed that isn't saved yet, or today's photos are all in. Then it becomes "Save note" (saves and leaves; waits for the mic like Log it) with a 56 px round camera button beside it for extra photos. Back still saves the note too. On a day the habit isn't due the bar stays "Take a photo", because `saveNote()` only keeps notes for scheduled days.
- **Sign-in screen:** not in the prototype. Email, then the code from the email, styled like Welcome. It remembers the email and step, so coming back from Mail lands on the code box.
- **Start links:** `?screen=home|welcome|setup|create|log|analysis|celebrate|decide` (plus `&firstRun=1`, `&newUser=1`, `&dial=1`, and `&more=1` for every tracking type with times of day, `&id=outreach|water|timetable` to pick one) open a canvas frame on the seed data, in memory only. They never reach Supabase or the offline copy.

## Working style

- Run `npm test` before saying a step is done. Add a test for every rule you touch.
- Test on the deployed `pages.dev` URL on an iPhone for anything involving notifications, the microphone or installing.
- Keep `HANDOFF.md` fully up to date (the user's request, Dec 11): what's live, open items and decisions. Update it in the same change as the work.
- Docs in `design/`: `system-design.md`, `picture-tracking.md`, `metric-and-schedule.md`, `ombre-and-home.md`, `deployment-plan.md`. Where they disagree, `deployment-plan.md` wins, then the prototype.
