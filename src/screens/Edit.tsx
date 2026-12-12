// Edit a running experiment (not in the prototype, see CLAUDE.md): loosen or reword the rule when it
// isn't working, start the 65 days over, or remove it. Styled like New Experiment.
import { useState } from 'react'
import { formatDay, type Analysis, type DateKey } from '../lib/consistency.ts'
import { sameDays, type ExperimentEdit } from '../store.ts'
import { BackIcon, C, primaryButton, roundIconButton, screenRoot, stickyBar, TOP } from '../ui.tsx'
import { DayPicker, field, label, pill } from './Create.tsx'

interface Props {
  a: Analysis
  today: DateKey
  onBack: () => void
  onSave: (edit: ExperimentEdit) => void
  onRemove: () => void
}

export function Edit({ a, today, onBack, onSave, onRemove }: Props) {
  const ex = a.ex
  const [title, setTitle] = useState(ex.title)
  const [days, setDays] = useState(ex.scheduleDays)
  const [where, setWhere] = useState(ex.where ?? '')
  const [why, setWhy] = useState(ex.why ?? '')
  const [chosen, setChosen] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const daysChanged = !sameDays(days, ex.scheduleDays)
  // New days always start over: they decide which past days counted, and those aren't rescored.
  const startOver = chosen || daysChanged
  const changed = title.trim() !== ex.title || daysChanged || where.trim() !== (ex.where ?? '') || why.trim() !== (ex.why ?? '')
  const valid = title.trim().length > 0 && days.length > 0 && (changed || startOver)

  return (
    <div style={screenRoot}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20, padding: `${TOP} 24px 24px`, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button onClick={onBack} aria-label="Back" style={roundIconButton}>
            <BackIcon />
          </button>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 500, lineHeight: 1.2, color: C.headA }}>
            <span>Edit</span>
            <span style={{ color: C.headB, marginLeft: '0.28em' }}>Experiment</span>
          </h1>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="edit-title" style={label}>
            Experiment title
          </label>
          <input id="edit-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} style={field} />
          <span style={{ fontSize: 12, lineHeight: 1.4, color: C.ink2 }}>Not working out? Make the rule smaller, so most days can be a yes.</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={label}>When?</span>
          <DayPicker days={days} onChange={setDays} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="edit-where" style={label}>
            Where?
          </label>
          <input id="edit-where" type="text" value={where} onChange={(e) => setWhere(e.target.value)} placeholder="At work, home, or with my bf" style={field} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="edit-why" style={label}>
            Why?
          </label>
          <textarea
            id="edit-why"
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            rows={2}
            placeholder="What you hope changes by the end"
            style={{ ...field, minHeight: undefined, padding: '12px 14px', lineHeight: 1.4, resize: 'none', display: 'block' }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={label}>Your progress</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
            <button aria-pressed={!startOver} disabled={daysChanged} onClick={() => setChosen(false)} style={{ ...pill(!startOver), minHeight: 44, opacity: daysChanged ? 0.5 : 1 }}>
              Keep my history
            </button>
            <button aria-pressed={startOver} onClick={() => setChosen(true)} style={{ ...pill(startOver), minHeight: 44 }}>
              Start over at day 1
            </button>
          </div>
          <span role="status" style={{ fontSize: 12, lineHeight: 1.45, color: C.ink2 }}>
            {daysChanged
              ? `New days start the 65 days again today, ${formatDay(today)}. Past days aren’t rescored against days you never planned.`
              : startOver
                ? `Day 1 becomes today, ${formatDay(today)}. Earlier days stop counting; anything logged today stays.`
                : `You stay on day ${a.dayNum} and every past day keeps its result.`}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center', paddingTop: 4 }}>
          {confirming ? (
            <div role="alertdialog" aria-label="Remove experiment" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, background: C.card, borderRadius: 16, width: '100%', boxSizing: 'border-box' }}>
              <span style={{ fontSize: 14, lineHeight: 1.45 }}>
                Remove “{ex.title}” with all its logs{a.picture ? ' and photos' : ''}? This can’t be undone.
              </span>
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  style={{ flex: 1, minHeight: 44, borderRadius: 999, border: `1.5px solid ${C.rule}`, background: 'transparent', color: C.ink, fontSize: 14, cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={onRemove}
                  style={{ flex: 1, minHeight: 44, borderRadius: 999, border: 0, background: C.red, color: '#FFFFFF', fontSize: 14, fontWeight: 500, cursor: 'pointer' }}
                >
                  Remove for good
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              style={{ minHeight: 44, padding: '0 20px', borderRadius: 999, border: 0, background: 'transparent', color: C.red, fontSize: 14, cursor: 'pointer' }}
            >
              Remove experiment
            </button>
          )}
        </div>
      </div>

      <div style={stickyBar}>
        <button
          onClick={() => valid && onSave({ title, days, where, why, startOver })}
          disabled={!valid}
          style={{ ...primaryButton, background: valid ? C.green : C.disabledBg, color: valid ? '#FFFFFF' : C.disabledFg }}
        >
          {startOver ? 'Save and start over' : 'Save changes'}
        </button>
      </div>
    </div>
  )
}
