# Ombre, and a shorter Home

Built Dec 25, 2026, from the owner's list. The Ombre rules were decided by the builder and are listed in `HANDOFF.md` for the owner to confirm.

## Ombre

A target that starts easy and rises: 1 cold outreach, then 2, then 3.

**When it goes up**

1. *After N days at target (picked).* It rises when the current level has been shown to work. A miss just waits.
2. *Every N calendar days.* Simpler to say, but after a bad week the target is harder than the one just missed.
3. *A streak of N days.* One miss throws away the progress, which is harsher than the rest of the app.

**What below target means**

1. *Still done (picked).* Same as a Metric: the score is the check-in, and a low number is never a reason to skip logging.
2. *Missed.* The score would then measure two things, and a rising target would lower it for doing the same amount.

**Keeping the past still**

The target is saved on each log (`logs.target`). Working it out again from the numbers every time would change old days whenever the numbers were edited. The current target is worked out from the logs (`rampAt()`), so nothing needs to run at midnight.

It is stored as a Metric with a `ramp`, not as a fourth tracking kind, so a copy of the app that hasn't updated shows it as a plain Metric.

## Home

- **Today** is grouped by Morning, Afternoon (from 12), Evening (from 5 pm) and Any time. A group is open when its time has come and something is left to log. A tap opens or closes it for the rest of the day.
- A group stays open right after its last log, so the new standing on that row is seen.
- **The tiers** repeat what Today shows, so they are closed to a heading and a count. A tap opens one, and the phone remembers it.
- With no times set, Today looks as it did.
