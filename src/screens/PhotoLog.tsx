// Log today for a picture habit (design/picture-tracking.md): the photos are the log. A big camera
// button, today's photos, the counter, then the note and mic. No Yes/No: each photo saves itself. Once
// there's something typed to save, or today's photos are in, the big button becomes "Save note" and the
// camera moves beside it. Going back saves the note too. Styled like the Log screen.
import { useState } from 'react'
import { formatDay, type Analysis, type DateKey } from '../lib/consistency.ts'
import { PhotoStrip, photosFor, usePhotoPicker } from '../photos.tsx'
import type { StoredPhoto } from '../store.ts'
import { BackIcon, C, CameraIcon, UploadIcon, eyebrow, primaryButton, roundIconButton, screenRoot, serif, stickyBar, TOP } from '../ui.tsx'
import { VoiceButton, useAfterVoice, useVoice, voiceStatus } from '../voice.tsx'
import { PHASE_PROMPTS } from './Log.tsx'

interface Props {
  /** As of the day being logged. */
  a: Analysis
  /** The day being logged: today, or yesterday in the grace period. */
  today: DateKey
  yesterday?: boolean
  initialNote: string
  /** Adds photos; resolves when they're saved on the phone. */
  onPhotos: (files: File[], mode: 'camera' | 'library') => Promise<void>
  onOpenPhoto: (p: StoredPhoto) => void
  onBack: (note: string) => void
  /** "Save note", once something is typed or today's photos are in: keeps the note and leaves. */
  onSave: (note: string) => void
  /** Keep the typed note when leaving for the review sheet, the day view or the celebration. */
  onNote: (note: string) => void
}

export function PhotoLog({ a, today, yesterday = false, initialNote, onPhotos, onOpenPhoto, onBack, onSave, onNote }: Props) {
  // The same fallback as Log: a finished trial's phase has no question of its own.
  const prompt = PHASE_PROMPTS[a.phase] || 'How it went, what got in the way'
  const [note, setNote] = useState(initialNote)
  const [busy, setBusy] = useState(false)
  const todays = photosFor(a.ex.photos as StoredPhoto[] | undefined, today)
  const left = Math.max(0, a.photoTarget - a.photosToday)
  const canAdd = !a.ex.decision && !busy

  const add = (mode: 'camera' | 'library') => async (files: File[]) => {
    setBusy(true)
    onNote(note)
    try {
      await onPhotos(files, mode)
    } finally {
      setBusy(false)
    }
  }
  const camera = usePhotoPicker('camera', add('camera'))
  const library = usePhotoPicker('library', add('library'))

  const voice = useVoice('log', (f) => {
    if (f.note) setNote((cur) => (cur.trim() ? `${cur.trim()} ${f.note}` : f.note!))
  })
  const status = voiceStatus(voice.state)
  // Pressed while the mic is on: stop, let the note fill in, then save, like Log it.
  const save = useAfterVoice(voice, () => onSave(note))
  // Only when there's a day for the note to go on (saveNote() keeps notes for scheduled days alone).
  // Taking a photo saves the note as well, so with photos still to go the camera is the big button again.
  const typed = note.trim() !== initialNote.trim()
  const showSave = (typed || a.loggedToday) && a.dueToday && !a.ex.decision

  return (
    <div style={screenRoot}>
      {camera.element}
      {library.element}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22, padding: `${TOP} 24px 24px`, flex: 1 }}>
        <button onClick={() => onBack(note)} aria-label="Back" style={roundIconButton}>
          <BackIcon />
        </button>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={eyebrow}>
            Day {a.dayNum}/65 · {a.phase}
          </span>
          <h1 style={{ margin: 0, fontSize: 32, fontWeight: 500, lineHeight: 1.15, color: C.ink, textWrap: 'balance' }}>{a.title}</h1>
          <span style={{ fontSize: 14, color: C.ink2 }}>
            {formatDay(today)}
            {yesterday ? ' · yesterday' : ''}
          </span>
          {a.ex.where && <span style={{ fontSize: 15, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{a.ex.where}</span>}
        </div>

        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <span role="status" aria-label={`${a.photosToday} of ${a.photoTarget} photos ${yesterday ? 'yesterday' : 'today'}`} style={{ fontSize: 56, lineHeight: 1, color: a.loggedToday ? C.green : C.ink, ...serif }}>
            {a.photosToday}
            <span style={{ fontSize: 28, color: C.ink2 }}>/{a.photoTarget}</span>
          </span>
          <span style={{ fontSize: 18, fontWeight: 500, color: a.loggedToday ? C.greenText : a.dueToday ? C.ink : C.ink2 }}>
            {!a.dueToday ? 'Not scheduled today' : a.loggedToday ? (yesterday ? 'Done for yesterday' : 'Done for today') : `${left} more ${left === 1 ? 'photo' : 'photos'} to take`}
          </span>
        </div>

        <PhotoStrip
          photos={todays}
          onOpen={(p) => {
            onNote(note)
            onOpenPhoto(p)
          }}
        />

        <button
          type="button"
          onClick={library.open}
          disabled={!canAdd}
          style={{
            alignSelf: 'flex-start',
            minHeight: 44,
            padding: '0 16px',
            borderRadius: 999,
            border: `1.5px solid ${C.rule}`,
            background: 'transparent',
            color: C.ink,
            fontSize: 14,
            cursor: canAdd ? 'pointer' : 'default',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <UploadIcon />
          Upload photos
        </button>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* The question is the label, not a placeholder, so it stays while taking the photos and typing. */}
          <label htmlFor="photo-note" style={{ fontSize: 18, fontWeight: 500, lineHeight: 1.3 }}>
            {yesterday ? prompt.replace('today', 'yesterday') : prompt}
          </label>
          <div style={{ position: 'relative' }}>
            <textarea
              id="photo-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="Optional"
              style={{
                boxSizing: 'border-box',
                padding: '14px 60px 14px 16px',
                borderRadius: 16,
                border: 0,
                background: C.card,
                fontSize: 15,
                lineHeight: 1.45,
                color: C.ink,
                width: '100%',
                resize: 'none',
                display: 'block',
              }}
            />
            <VoiceButton
              state={voice.state}
              onToggle={voice.toggle}
              label="Record a voice note"
              size={44}
              iconSize={20}
              style={{ position: 'absolute', right: 8, bottom: 8 }}
            />
          </div>
          {status && (
            <span role="status" style={{ fontSize: 13, lineHeight: 1.4, color: status.color }}>
              {status.text}
            </span>
          )}
        </div>
      </div>

      {showSave ? (
        <div style={{ ...stickyBar, display: 'flex', alignItems: 'center', gap: 12 }}>
          <button type="button" onClick={() => save.run()} disabled={busy || save.pending} style={{ ...primaryButton, flex: 1, width: 'auto', opacity: busy ? 0.7 : 1 }}>
            {busy ? 'Saving…' : save.pending ? 'Saving what you said…' : 'Save note'}
          </button>
          <button
            type="button"
            onClick={camera.open}
            disabled={!canAdd}
            aria-label={a.photosToday ? 'Take another photo' : 'Take a photo'}
            style={{
              width: 56,
              height: 56,
              flexShrink: 0,
              padding: 0,
              borderRadius: 999,
              border: `1.5px solid ${C.rule}`,
              background: C.card,
              color: C.ink,
              cursor: canAdd ? 'pointer' : 'default',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <CameraIcon />
          </button>
        </div>
      ) : (
        <div style={stickyBar}>
          <button
            type="button"
            onClick={camera.open}
            disabled={!canAdd}
            style={{ ...primaryButton, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 10, opacity: busy ? 0.7 : 1 }}
          >
            <CameraIcon />
            {busy ? 'Saving…' : 'Take a photo'}
          </button>
        </div>
      )}
    </div>
  )
}
