// A logged day's note on Analysis: tap it to change the words. Not in the prototype (see CLAUDE.md).
import { useState } from 'react'
import { formatDay, type DateKey } from '../lib/consistency.ts'
import { C } from '../ui.tsx'

const text = { fontSize: 13, lineHeight: 1.4 } as const
const action = { minHeight: 44, padding: '0 18px', borderRadius: 999, fontSize: 14, fontWeight: 500, cursor: 'pointer' } as const

/**
 * `onSave` is left out where notes can't be changed (after the decision): then it's plain text.
 * `required`: the day's log needs a note, so Save waits for one.
 */
export function NoteText({ day, note, required, onSave }: { day: DateKey; note: string; required: boolean; onSave?: (day: DateKey, note: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  if (!onSave) return <span style={text}>{note}</span>
  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(note)}
        aria-label={`Edit the note for ${formatDay(day)}`}
        style={{ ...text, minHeight: 44, padding: 0, border: 0, background: 'transparent', color: C.ink, fontFamily: 'inherit', textAlign: 'left', overflowWrap: 'anywhere', cursor: 'pointer' }}
      >
        {note}
      </button>
    )
  }
  const blocked = required && !draft.trim()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4 }}>
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={3}
        aria-label={`Note for ${formatDay(day)}`}
        // 16 px, or iOS zooms the page when the field is focused.
        style={{ boxSizing: 'border-box', width: '100%', padding: '10px 12px', borderRadius: 12, border: `1.5px solid ${C.rule}`, background: C.cream, color: C.ink, fontFamily: 'inherit', fontSize: 16, lineHeight: 1.4, resize: 'none', display: 'block' }}
      />
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button type="button" onClick={() => setDraft(null)} style={{ ...action, border: `1.5px solid ${C.rule}`, background: 'transparent', color: C.ink }}>
          Cancel
        </button>
        <button
          type="button"
          disabled={blocked}
          onClick={() => {
            onSave(day, draft)
            setDraft(null)
          }}
          style={{ ...action, border: 0, background: C.green, color: C.cream, opacity: blocked ? 0.45 : 1 }}
        >
          Save note
        </button>
      </div>
    </div>
  )
}
