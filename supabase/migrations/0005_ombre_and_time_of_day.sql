-- Ombre habits and time of day (design/ombre-and-home.md). 0004 is left free: another change has it.
-- Safe to run before or after the app is deployed: the app checks for these columns and hides both
-- features until they exist. Only adds empty columns, so no existing row or score changes. Safe to run twice.

alter table experiments
  -- Groups Today on Home. Null = any time.
  add column if not exists time_of_day text
    constraint time_of_day_known check (time_of_day in ('morning', 'afternoon', 'evening')),
  -- Ombre, a Metric whose target goes up: {"start": 1, "step": 1, "every": 7, "max": null, "from": "2026-12-26"}.
  -- Null = a plain Metric.
  add column if not exists ramp jsonb
    constraint ramp_valid check (
      ramp is null
      or (
        tracking = 'metric'
        and ramp ?& array['start', 'step', 'every', 'max', 'from']
        and (ramp ->> 'start')::numeric >= 0
        and (ramp ->> 'step')::numeric > 0
        and (ramp ->> 'every')::numeric >= 1
      )
    );

-- Ombre: the target on the day it was logged. Written once with the log, so raising or changing the
-- target later never touches a past day.
alter table logs add column if not exists target numeric;

-- Let the API see the new columns straight away.
notify pgrst, 'reload schema';
