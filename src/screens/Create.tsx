// New experiment form.
import { useState, type CSSProperties } from 'react'
import { TIMES, validRamp, weeklyStarts, type DateKey, type RampForm, type TimeOfDay, type Weekday } from '../lib/consistency.ts'
import { sameDays, store, useStore } from '../store.ts'
import { BackIcon, C, chip, haptic, primaryButton, roundIconButton, screenRoot, serif, stickyBar, TOP } from '../ui.tsx'
import { VoiceButton, useAfterVoice, useVoice, voiceStatus } from '../voice.tsx'
import { NumberInput } from './NumberInput.tsx'

const TYPES: [string, Weekday[]][] = [
  ['Every day', [0, 1, 2, 3, 4, 5, 6]],
  ['Weekdays', [1, 2, 3, 4, 5]],
  ['Weekends', [0, 6]],
]
const DAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const DAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const DAY_IDX = [1, 2, 3, 4, 5, 6, 0]
const SUGGESTIONS = ['Eat 3 meals a day', 'Stretch before bed', 'Wake up at 5:30']

export const label: CSSProperties = { fontSize: 14, fontWeight: 500 }
export const field: CSSProperties = {
  minHeight: 46,
  boxSizing: 'border-box',
  padding: '0 14px',
  borderRadius: 12,
  border: `1.5px solid ${C.rule}`,
  background: C.card,
  fontSize: 15,
  color: C.ink,
  width: '100%',
}
export const textArea: CSSProperties = { ...field, minHeight: undefined, padding: '12px 14px', lineHeight: 1.4, resize: 'none', display: 'block' }
const stepper = (enabled: boolean): CSSProperties => ({
  width: 44,
  height: 44,
  borderRadius: 999,
  border: `1.5px solid ${C.rule}`,
  background: 'transparent',
  color: enabled ? C.ink : C.disabledBg,
  fontSize: 20,
  cursor: enabled ? 'pointer' : 'default',
})

export const pill = (on: boolean): CSSProperties => {
  const c = chip(on)
  return {
    minHeight: 36,
    padding: '0 6px',
    borderRadius: 999,
    border: `1.5px solid ${c.borderColor}`,
    background: c.background,
    color: c.color,
    fontSize: 12,
    fontWeight: 500,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  }
}

/** The "When?" control: three quick sets and one button per day of the week. */
export function DayPicker({ days, onChange }: { days: Weekday[]; onChange: (days: Weekday[]) => void }) {
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        {TYPES.map(([name, set]) => {
          const on = sameDays(days, set)
          return (
            <button key={name} aria-pressed={on} onClick={() => onChange([...set])} style={pill(on)}>
              {name}
            </button>
          )
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
        {DAY_LABELS.map((l, i) => {
          const dow = DAY_IDX[i]
          const on = days.includes(dow)
          const c = chip(on)
          return (
            <button
              key={i}
              aria-pressed={on}
              aria-label={DAY_FULL[i]}
              onClick={() => onChange(days.includes(dow) ? days.filter((x) => x !== dow) : [...days, dow])}
              style={{ width: 36, height: 36, borderRadius: 999, border: `1.5px solid ${c.borderColor}`, background: c.background, color: c.color, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}
            >
              {l}
            </button>
          )
        })}
      </div>
    </>
  )
}

/** What a Metric habit counts (New Experiment and Edit). */
export function MeasureField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <label htmlFor="exp-measure" style={label}>
        What will you measure?
      </label>
      <input id="exp-measure" type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder="# of job apps" style={field} />
    </div>
  )
}

/** When in the day: Home groups Today by it. */
export function TimePicker({ time, onChange }: { time: TimeOfDay | null; onChange: (t: TimeOfDay | null) => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
      {TIMES.map((t) => (
        <button key={t.name} type="button" aria-pressed={time === t.id} onClick={() => onChange(t.id)} style={pill(time === t.id)}>
          {t.name}
        </button>
      ))}
    </div>
  )
}

/** The habit's exact system (saved in where_note: it was "Where?" until Dec 25, and old answers stay). */
export function SystemField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <label htmlFor={id} style={label}>
        What’s your system?
      </label>
      <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={2} placeholder="After breakfast, at my desk, before I open my email" style={textArea} />
    </div>
  )
}

/** An Ombre's numbers while they are being typed. */
export type RampDraft = { [K in keyof RampForm]: number | null }
export const NEW_RAMP: RampDraft = { start: 1, step: 1, every: 7, max: null }

const RAMP_FIELDS: { key: keyof RampDraft; name: string; placeholder?: string }[] = [
  { key: 'start', name: 'Start at' },
  { key: 'step', name: 'Go up by' },
  { key: 'every', name: 'After days at target' },
  { key: 'max', name: 'Stop at', placeholder: 'No limit' },
]

/** Ombre: where the target starts, how much it goes up, how often, and where it stops. */
export function RampFields({ ramp, onChange }: { ramp: RampDraft; onChange: (r: RampDraft) => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
      {RAMP_FIELDS.map((f) => (
        <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor={`ramp-${f.key}`} style={label}>
            {f.name}
          </label>
          <NumberInput id={`ramp-${f.key}`} value={ramp[f.key]} onChange={(v) => onChange({ ...ramp, [f.key]: v })} placeholder={f.placeholder} style={field} />
        </div>
      ))}
    </div>
  )
}

export function Create({ today, onBack, onCreated }: { today: DateKey; onBack: () => void; onCreated: (id: string) => void }) {
  const { experiments, firstRun, newColumns } = useStore()
  const [title, setTitle] = useState('')
  const [days, setDays] = useState<Weekday[]>([0, 1, 2, 3, 4, 5, 6])
  const [where, setWhere] = useState('')
  const [why, setWhy] = useState('')
  const [tracking, setTracking] = useState<'check' | 'picture' | 'metric' | 'ombre'>('check')
  const [photoTarget, setPhotoTarget] = useState(1)
  const [measure, setMeasure] = useState('')
  const [ramp, setRamp] = useState(NEW_RAMP)
  const [time, setTime] = useState<TimeOfDay | null>(null)

  // Voice fills only what was said; everything stays editable before Start experiment.
  const voice = useVoice('create', (f) => {
    if (f.title) setTitle(f.title)
    if (f.schedule_days) setDays(f.schedule_days)
    if (f.where) setWhere(f.where)
    if (f.why) setWhy(f.why)
  })
  const status = voiceStatus(voice.state)

  const limit = weeklyStarts(experiments, today)
  const valid = title.trim().length > 0 && days.length > 0 && ((tracking !== 'metric' && tracking !== 'ombre') || measure.trim().length > 0) && (tracking !== 'ombre' || validRamp(ramp)) && !limit.limitReached

  // Pressed while the mic is on: stop, let the form fill in, then start (the user's request, Dec 11).
  const start = useAfterVoice(voice, () => {
    if (!valid) return
    const id = store.createExperiment(
      { title, days, where, why, tracking: tracking === 'ombre' ? 'metric' : tracking, photoTarget, measure, timeOfDay: time, ...(tracking === 'ombre' && validRamp(ramp) ? { ramp } : {}) },
      today,
    )
    if (!id) return
    haptic('tap')
    onCreated(id)
  })
  const canStart = (valid || (start.busy && !limit.limitReached)) && !start.pending

  return (
    <div style={screenRoot}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20, padding: `${TOP} 24px 24px`, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button onClick={onBack} aria-label="Back" style={roundIconButton}>
            <BackIcon />
          </button>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 500, lineHeight: 1.2, color: C.headA }}>
            <span>{firstRun ? 'Your first' : 'New'}</span>
            <span style={{ color: C.headB, marginLeft: '0.28em' }}>{firstRun ? 'experiment' : 'Experiment'}</span>
          </h1>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="exp-title" style={label}>
            Experiment title
          </label>
          <input id="exp-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Eat 3 meals a day" style={field} />
          {firstRun && title.trim().length === 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 2 }}>
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => setTitle(s)}
                  style={{ minHeight: 36, padding: '0 12px', borderRadius: 999, border: '1.5px dashed #A9A295', background: 'transparent', color: C.ink, fontSize: 12, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap' }}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={label}>When?</span>
          <DayPicker days={days} onChange={setDays} />
          {newColumns && <TimePicker time={time} onChange={setTime} />}
        </div>

        <SystemField id="exp-where" value={where} onChange={setWhere} />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="exp-why" style={label}>
            Why?
          </label>
          <textarea
            id="exp-why"
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            rows={2}
            placeholder="What you hope changes by the end"
            style={textArea}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={label}>How are you tracking it?</span>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${newColumns ? 4 : 3}, minmax(0, 1fr))`, gap: 8 }}>
            <button aria-pressed={tracking === 'check'} onClick={() => setTracking('check')} style={pill(tracking === 'check')}>
              Check-in
            </button>
            <button aria-pressed={tracking === 'picture'} onClick={() => setTracking('picture')} style={pill(tracking === 'picture')}>
              Picture
            </button>
            <button aria-pressed={tracking === 'metric'} onClick={() => setTracking('metric')} style={pill(tracking === 'metric')}>
              Metric
            </button>
            {newColumns && (
              <button aria-pressed={tracking === 'ombre'} onClick={() => setTracking('ombre')} style={pill(tracking === 'ombre')}>
                Ombre
              </button>
            )}
          </div>
          {(tracking === 'metric' || tracking === 'ombre') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
              <MeasureField value={measure} onChange={setMeasure} />
              {tracking === 'ombre' && <RampFields ramp={ramp} onChange={setRamp} />}
            </div>
          )}
          {tracking === 'picture' && (
            // Not in the prototype (step 7): photos a day that make the day done. Fixed once it starts.
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '6px 6px 6px 14px', background: C.card, borderRadius: 14 }}>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 14, fontWeight: 500 }}>Photos a day</span>
                <span style={{ fontSize: 12, color: C.ink2 }}>This many photos on a day counts as done.</span>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button type="button" aria-label="Fewer photos a day" disabled={photoTarget <= 1} onClick={() => setPhotoTarget((n) => Math.max(1, n - 1))} style={stepper(photoTarget > 1)}>
                  −
                </button>
                <span aria-live="polite" aria-label={`${photoTarget} photos a day`} style={{ minWidth: 28, textAlign: 'center', fontSize: 22, ...serif }}>
                  {photoTarget}
                </span>
                <button type="button" aria-label="More photos a day" disabled={photoTarget >= 6} onClick={() => setPhotoTarget((n) => Math.min(6, n + 1))} style={stepper(photoTarget < 6)}>
                  +
                </button>
              </span>
            </div>
          )}
        </div>
      </div>

      <div style={{ ...stickyBar, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
        <span role="status" style={{ fontSize: 12, color: status ? status.color : limit.limitReached ? C.red : C.ink2, textAlign: 'center' }}>
          {status ? status.text : limit.line}
        </span>
        {/* Differs from the prototype on purpose: the mic sits in the bottom bar, under the thumb (see CLAUDE.md). */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
          <button
            onClick={() => start.run()}
            disabled={!canStart}
            style={{ ...primaryButton, width: 'auto', flex: 1, background: canStart || start.pending ? C.green : C.disabledBg, color: canStart || start.pending ? '#FFFFFF' : C.disabledFg }}
          >
            {start.pending ? 'Saving what you said…' : 'Start experiment'}
          </button>
          <VoiceButton state={voice.state} onToggle={voice.toggle} label="Describe your experiment by voice" size={56} />
        </div>
      </div>
    </div>
  )
}
