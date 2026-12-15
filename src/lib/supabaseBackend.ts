// The real Backend: supabase-js with the public URL and publishable key. Row Level Security on every
// table means this key can only ever reach the signed-in user's own rows.
import { FunctionsHttpError, createClient, isAuthRetryableFetchError, type AuthError } from '@supabase/supabase-js'
import { classify, type Backend, type Loaded, type SendResult } from './backend.ts'
import type { LoadedExperiment } from './rows.ts'
import type { FieldsFor, VoiceForm } from './voice.ts'

/**
 * Storage errors aren't PostgREST errors. A network failure has no status (retry). A refusal carries the
 * HTTP-style code in statusCode (e.g. "403"), sometimes on an HTTP 400 response.
 */
function storageResult(error: unknown): SendResult {
  const e = error as { status?: number; statusCode?: string }
  const status = Number(e.statusCode) || e.status || 0
  console.error('Photo storage failed', status)
  return classify(status, true)
}

/** Plain-language messages for what went wrong with voice, including which stage, to help debugging. */
async function voiceMessage(error: unknown): Promise<string> {
  if (!(error instanceof FunctionsHttpError)) return 'Voice needs a connection. Try again when you’re online.'
  const res = error.context as Response
  let body: { error?: string; stage?: string; status?: number } = {}
  try {
    body = await res.json()
  } catch {
    // Not JSON.
  }
  if (res.status === 401) return 'Sign in again to use voice.'
  if (res.status === 413) return 'That was too long. Keep it under a minute.'
  if (body.error === 'empty') return 'Didn’t catch anything. Try again, a little closer.'
  if (body.error === 'not_configured') return 'Voice isn’t set up yet (no OpenRouter key on the server).'
  if (body.stage === 'transcribe') return `Couldn’t turn that into text (${body.status ?? res.status}). Try again.`
  if (body.stage === 'sort') return `Heard you, but couldn’t sort it into the form (${body.status ?? res.status}). Try again.`
  return `Voice didn’t work (${res.status}). Try again.`
}

function authMessage(error: AuthError, step: 'send' | 'verify'): string {
  if (isAuthRetryableFetchError(error) || !error.status) return 'Can’t reach the server. Check your connection and try again.'
  if (error.status === 429 || error.code?.includes('rate_limit')) return 'Too many codes sent. Wait a few minutes, then try again.'
  if (step === 'verify') return 'That code didn’t work. Check it, or send a new one.'
  if (error.code === 'email_address_invalid' || error.code === 'validation_failed') return 'That email address doesn’t look right.'
  return error.message
}

export function supabaseBackend(url: string, publishableKey: string): Backend {
  const client = createClient(url, publishableKey, {
    // The default localStorage session keeps the installed app signed in. Sign-in is by code,
    // so there is never a session in the URL to pick up.
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  })

  return {
    async session() {
      const { data, error } = await client.auth.getSession()
      if (data.session) return { kind: 'user', userId: data.session.user.id }
      // An expired token that couldn't be refreshed (offline) comes back as no session plus an
      // error, while the session stays in storage. That isn't "signed out".
      if (error) return { kind: 'unknown' }
      return { kind: 'none' }
    },

    onSignedOut(callback) {
      client.auth.onAuthStateChange((event) => {
        // Supabase's advice: never await other Supabase calls inside this callback.
        if (event === 'SIGNED_OUT') setTimeout(callback, 0)
      })
    },

    async sendCode(email) {
      const { error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })
      return error ? { ok: false, message: authMessage(error, 'send') } : { ok: true }
    },

    async verifyCode(email, code) {
      const { data, error } = await client.auth.verifyOtp({ email, token: code, type: 'email' })
      if (error || !data.user) return { ok: false, message: error ? authMessage(error, 'verify') : 'Sign-in failed. Try again.' }
      return { ok: true, userId: data.user.id }
    },

    async load(userId) {
      // Never load as an anonymous visitor: RLS would return an empty list, not an error.
      const { data } = await client.auth.getSession()
      if (data.session?.user.id !== userId) return null
      // Logs and the decision are embedded per experiment, so the 1000-row cap on a top-level
      // query applies to experiments (at most 3 a week), not to logs.
      const [experiments, profile] = await Promise.all([
        client
          .from('experiments')
          .select(
            'id, title, where_note, why_note, schedule_days, past_schedules, tracking, photo_target, measure, start_date, created_at, logs(day, done, note, value, logged_at), decisions(*), ' +
              'photos(id, day, added_on, taken_at, source, path, thumb_path, bytes, sha256)',
          )
          .order('created_at'),
        client.from('profiles').select('timezone, reminder_on, reminder_time').eq('id', userId).maybeSingle(),
      ])
      if (experiments.error || profile.error) return null
      return { experiments: experiments.data as unknown as LoadedExperiment[], profile: profile.data } satisfies Loaded
    },

    async transcribe<F extends VoiceForm>(form: F, audio: string, format: string) {
      const { data, error } = await client.functions.invoke('transcribe', { body: { form, audio, format } })
      if (error) return { ok: false as const, message: await voiceMessage(error) }
      const d = data as { transcript: string; fields: FieldsFor[F] }
      return { ok: true as const, transcript: d.transcript, fields: d.fields }
    },

    async photoUrls(paths) {
      if (paths.length === 0) return {}
      const { data, error } = await client.storage.from('photos').createSignedUrls(paths, 60 * 60)
      if (error || !data) return {}
      const out: Record<string, string> = {}
      for (const d of data) if (d.path && d.signedUrl) out[d.path] = d.signedUrl
      return out
    },

    async send(op, files) {
      if (op.kind === 'photo') {
        if (!files) return 'drop' // the image is gone from the phone; nothing to upload
        const bucket = client.storage.from('photos')
        for (const [path, blob] of [
          [op.row.path, files.full],
          [op.row.thumb_path, files.thumb],
        ] as const) {
          const { error } = await bucket.upload(path, blob, { upsert: true, contentType: 'image/jpeg' })
          if (error) return storageResult(error)
        }
        const res = await client.from('photos').upsert(op.row, { onConflict: 'id' })
        if (res.error?.code === '23505') {
          // The same photo is already saved for this habit: keep that one, remove the copy just sent.
          await bucket.remove([op.row.path, op.row.thumb_path])
          return 'ok'
        }
        if (res.error) console.error('Sync write failed', op.kind, res.status, res.error.message)
        return classify(res.status, res.error !== null)
      }
      if (op.kind === 'unexperiment') {
        // The row first (its logs, photos rows and decision go with it), then the photo files.
        const res = await client.from('experiments').delete().eq('id', op.id)
        if (res.error) {
          console.error('Sync write failed', op.kind, res.status, res.error.message)
          return classify(res.status, true)
        }
        if (op.paths.length === 0) return 'ok'
        const { error } = await client.storage.from('photos').remove(op.paths)
        return error ? storageResult(error) : 'ok'
      }
      if (op.kind === 'unphoto') {
        const res = await client.from('photos').delete().eq('id', op.id)
        if (res.error) return classify(res.status, true)
        const { error } = await client.storage.from('photos').remove(op.paths)
        return error ? storageResult(error) : 'ok'
      }
      const res =
        op.kind === 'experiment'
          ? await client.from('experiments').upsert(op.row)
          : op.kind === 'log'
            ? await client.from('logs').upsert(op.row, { onConflict: 'experiment_id,day' })
            : op.kind === 'unlog'
              ? await client.from('logs').delete().eq('experiment_id', op.experimentId).eq('day', op.day)
              : op.kind === 'decision'
                ? await client.from('decisions').upsert(op.row, { onConflict: 'experiment_id' })
                : await client.from('profiles').upsert(op.row, { onConflict: 'id' })
      if (res.error) console.error('Sync write failed', op.kind, res.status, res.error.message)
      return classify(res.status, res.error !== null)
    },
  }
}
