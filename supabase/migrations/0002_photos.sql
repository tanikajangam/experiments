-- Step 7: photos for picture habits (design/picture-tracking.md, design/system-design.md).
-- The image bytes live in the private `photos` Storage bucket; this table holds one row per photo.

create table photos (
  id uuid primary key default gen_random_uuid(),
  experiment_id uuid not null references experiments on delete cascade,
  -- The day it counts for: the day it was taken, in the user's local time.
  day date not null,
  -- The local day it was added to the app. A photo only counts toward its day if added that same day,
  -- so a late upload never turns a missed day into done (the no-backfill rule).
  added_on date not null,
  -- When it was taken, local wall-clock time from the photo's EXIF; null when the photo had no date
  -- and the user picked the day.
  taken_at timestamp,
  source text not null check (source in ('camera', 'upload')),
  -- Object keys in the bucket: {user_id}/{experiment_id}/{day}/{id}.jpg and {id}_t.jpg (320 px).
  path text not null,
  thumb_path text not null,
  bytes integer not null,
  -- Blocks the same photo being added twice to one habit.
  sha256 text not null,
  created_at timestamptz not null default now(),
  unique (experiment_id, sha256)
);

alter table photos enable row level security;

create policy own_photos on photos for all
  using (exists (select 1 from experiments e where e.id = experiment_id and e.user_id = auth.uid()))
  with check (exists (select 1 from experiments e where e.id = experiment_id and e.user_id = auth.uid()));

-- Private bucket: JPEGs only (the phone converts and resizes), at most 5 MB each.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

-- Each person reads and writes only under their own folder, {user_id}/...
create policy photos_read_own on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy photos_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
-- Update is needed so a retried upload can overwrite its own file (upsert).
create policy photos_update_own on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy photos_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
