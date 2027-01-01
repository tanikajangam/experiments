// Edit a running experiment (not in the prototype, see CLAUDE.md): loosen or reword the rule when it
// isn't working, change the days, turn a check-in into a Metric or back, start over, or remove it. Styled like New Experiment.
import { useState } from 'react'
import { goesDown, lastDay, newDaysStart, validRamp, type Analysis, type DateKey, type RampDraft, type TimeOfDay } from '../lib/consistency.ts'
import { sameDays, useStore, type ExperimentEdit } from '../store.ts'
import { BackIcon, C, primaryButton, roundIconButton, screenRoot, stickyBar, TOP } from '../ui.tsx'
import { DayPicker, MeasureField, SystemField, TimePicker, field, label, pill, textArea } from './Create.tsx'
import { NEW_RAMP, StairSetup } from './Stairs.tsx'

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
  const [measure, setMeasure] = useState(ex.measure ?? '')
  const { newColumns } = useStore()
  const [tracking, setTracking] = useState<'check' | 'metric' | 'ombre'>(ex.ramp ? 'ombre' : a.metric ? 'metric' : 'check')
  const metric = tracking !== 'check'
  const [time, setTime] = useState<TimeOfDay | null>(ex.timeOfDay ?? null)
  const [startOver, setStartOver] = useState(false)
  // An Ombre opens on its target now, or its first one when starting over, until a number is typed.
  const saved: RampDraft = ex.ramp ? { ...ex.ramp, start: startOver ? ex.ramp.start : (a.ramp?.target ?? ex.ramp.start), down: goesDown(ex.ramp) } : NEW_RAMP
  const [typedRamp, setTypedRamp] = useState<RampDraft | null>(null)
  const { start, step, every, max, down } = typedRamp ?? saved
  const ramp: RampDraft = { start, step, every, max, down }
  const sameRamp = !!ex.ramp && start === saved.start && step === saved.step && every === saved.every && max === saved.max && down === saved.down
  // One from before Dec 28 may have no stop; it can stay that way.
  const stopOk = max !== null || (!!ex.ramp && ex.ramp.max === null)
  const [confirming, setConfirming] = useState(false)

  const daysChanged = !sameDays(days, ex.scheduleDays)
  const measureChanged = metric && (!a.metric || measure.trim() !== ex.measure)
  const rampChanged = (tracking === 'ombre') !== !!ex.ramp || (tracking === 'ombre' && !sameRamp)
  const toCheck = !metric && a.metric
  const changed = toCheck || measureChanged || rampChanged || time !== (ex.timeOfDay ?? null) || title.trim() !== ex.title || daysChanged || where.trim() !== (ex.where ?? '') || why.trim() !== (ex.why ?? '')
  const valid = title.trim().length > 0 && days.length > 0 && (!metric || measure.trim().length > 0) && (tracking !== 'ombre' || (validRamp(ramp) && stopOk)) && (changed || startOver)

  // A picture habit stays one.
  const kinds: ['check' | 'metric' | 'ombre', string][] = a.picture
    ? []
    : [['check', 'Check-in'], ['metric', 'Metric'], ...(newColumns ? [['ombre', 'Ombre'] as ['ombre', string]] : [])]
  const save = () => {
    if (!valid) return
    const target = tracking === 'ombre' ? (validRamp(ramp) ? { ramp } : {}) : ex.ramp ? { ramp: null } : {}
    onSave({ title, days, where, why, startOver, timeOfDay: time, ...(metric ? { measure, ...target } : toCheck ? { tracking: 'check' } : {}) })
  }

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
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={label}>When?</span>
          <DayPicker days={days} onChange={setDays} />
          {newColumns && <TimePicker time={time} onChange={setTime} />}
        </div>

        <SystemField id="edit-where" value={where} onChange={setWhere} />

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
            style={textArea}
          />
        </div>

        {kinds.length > 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span style={label}>How are you tracking it?</span>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${kinds.length}, minmax(0, 1fr))`, gap: 8 }}>
              {kinds.map(([id, name]) => (
                <button key={id} type="button" aria-pressed={tracking === id} onClick={() => setTracking(id)} style={{ ...pill(tracking === id), minHeight: 44 }}>
                  {name}
                </button>
              ))}
            </div>
          </div>
        )}
        {metric && <MeasureField value={measure} onChange={setMeasure} />}
        {tracking === 'ombre' && (
          <StairSetup
            id="edit"
            ramp={ramp}
            onChange={setTypedRamp}
            days={days}
            first={startOver ? today : newDaysStart(ex, today)}
            {...(startOver ? {} : { dayOne: ex.startDate, last: lastDay(ex), hits: sameRamp && a.ramp ? a.ramp.hits % ex.ramp!.every : 0 })}
          />
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={label}>Your progress</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
            <button aria-pressed={!startOver} onClick={() => setStartOver(false)} style={{ ...pill(!startOver), minHeight: 44 }}>
              Keep my history
            </button>
            <button aria-pressed={startOver} onClick={() => setStartOver(true)} style={{ ...pill(startOver), minHeight: 44 }}>
              Start over at day 1
            </button>
          </div>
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
          onClick={save}
          disabled={!valid}
          style={{ ...primaryButton, background: valid ? C.green : C.disabledBg, color: valid ? '#FFFFFF' : C.disabledFg }}
        >
          {startOver ? 'Save and start over' : 'Save changes'}
        </button>
      </div>
    </div>
  )
}
