-- Metric habits, and changing the days of the week without starting over (design/metric-and-schedule.md).
-- Run this before deploying the app or the remind function: both read the new columns.

-- Metric: a check-in plus one number, asked on days the habit was done.
alter table experiments drop constraint experiments_tracking_check;
alter table experiments add constraint experiments_tracking_check check (tracking in ('check', 'picture', 'metric'));
alter table experiments
  -- What is counted, e.g. 'Pages read'.
  add column measure text,
  -- Earlier schedules, oldest first: [{"until": "2026-12-14", "days": [0,1,2,3,4,5,6]}]. schedule_days is
  -- always the current one. Past days are judged by the schedule that applied then.
  add column past_schedules jsonb not null default '[]'::jsonb,
  add constraint metric_has_measure check (tracking <> 'metric' or measure is not null);

-- The number for that day. Null on missed days, on other habits, and on days logged before the
-- habit became a Metric. It never changes the score.
alter table logs add column value numeric;
