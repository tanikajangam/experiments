-- The day a log was made, as the phone saw it. `logged_at` is filled in by the server when the row first
-- arrives, so a log made on time but sent after midnight (no signal, app closed) looked like one made the
-- next day. The app now sends its own local day with each log, the way photos send `added_on`.
-- Safe to run before or after the app is deployed: the app checks for the column and leaves it out of
-- writes until it exists. Only adds an empty column, so no existing row or score changes: rows without
-- it are read from `logged_at`, exactly as before. Safe to run twice.

alter table logs add column if not exists logged_on date;

-- Let the API see the new column straight away.
notify pgrst, 'reload schema';
