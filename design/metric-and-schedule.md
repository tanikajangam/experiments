# Metric habits and changing the days

Built Dec 15, 2026. Designed with the owner; the screens started from their Metric canvas and were then simplified.

## Why

- A yes or no says the habit happened, not how it went. Some habits have an amount worth watching, such as the number of job applications.
- A rule sometimes turns out to apply on fewer days than planned. Restarting the 65 days for that threw away real history.
- One tap on Home made logging too easy to do without thinking.

## What was decided

- **The score stays the check-in.** The measure is shown beside it and never changes it, so a low number is never a reason to skip logging.
- **A metric is a name and a number.** Yes/no, a 1 to 5 scale and a separate unit were all tried on paper or in the preview and dropped as clutter.
- **Check-in to Metric keeps everything.** Earlier days show "not recorded". The way back isn't offered.
- **A day is judged by the schedule that applied on that day.** New days start today, or tomorrow if today is already logged.
- **Logging always takes a note or a number**, from Home, Analysis and the Yesterday section alike.

## Approaches considered

**Keeping history when the days change**

1. *Remember earlier schedules on the experiment (picked).* `past_schedules` holds each old set of days and its last day. Blank past days stay missed, and old logs need no changes.
2. *Write a log row for every past scheduled day.* Simple to read later, but it invents logs the owner never made, and a blank would look like a logged "no".
3. *Score old logs against the new days.* No new data, but it rescores the past, which the no-backfill rule forbids.

**Storing the number**

1. *One number on the log (picked).* `logs.value`. One measure per habit.
2. *A separate table of measures.* Allows several per habit, which nobody asked for, and adds a second thing to sync offline.

## Worth knowing

- With fewer scheduled days, the last-7 score moves slowly: at two days a week, old results take about three and a half weeks to leave it.
- An old build on another device can't show a Metric habit properly, so update every installed copy after going live.
