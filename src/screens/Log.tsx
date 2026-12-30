// Log a day: yes or not today, then the measure (Metric habits) or a note. Home's x and check both open
// this, so logging always takes a moment's thought (the user's request, Dec 15). It also logs
// yesterday: `a` and `today` are then as of yesterday.
import { useState, type ReactNode } from 'react'
import { MAX_VALUE, WINDOW, formatDay, logMissing, logPreview, round2, type Analysis, type DateKey } from '../lib/consistency.ts'
import { tapSize } from '../lib/stairs.ts'
import { BackIcon, C, CheckIcon, CrossIcon, ease, eyebrow, haptic, primaryButton, roundIconButton, screenRoot, serif, stickyBar, TOP } from '../ui.tsx'
import { VoiceButton, useAfterVoice, useVoice, voiceStatus } from '../voice.tsx'
import { NumberInput } from './NumberInput.tsx'

/** What to note, by phase. */
export const PHASE_PROMPTS: Record<string, string> = {
  'Initiation phase': 'What made today easier or harder?',
  'Momentum phase': 'Did it take less effort than last week?',
  'Integration phase': 'Did you have to think about it today?',
  Decision: 'Anything worth remembering?',
}

/** What the button says until there's enough to log. */
const MISSING = { choice: 'Choose one to log', number: 'Add the number to log', note: 'Add a note to log' }

interface Props {
  a: Analysis
  today: DateKey
  /** Starting answer: today's log if there is one, otherwise what was tapped on Home. */
  initialDone: boolean | null
  initialNote: string
  /** Metric habits: the number already logged, if any. */
  initialValue?: number | null
  /** Logging yesterday, in the grace period. */
  yesterday?: boolean
  onBack: () => void
  onSubmit: (done: boolean, note: string, value: number | null) => void
  onClear: () => void
  /** Picture habits (only a "no" is logged here): Yes goes to the picture page instead. */
  onPhotos?: () => void
}

export function Log({ a, today, initialDone, initialNote, initialValue = null, yesterday = false, onBack, onSubmit, onClear, onPhotos }: Props) {
  const [done, setDone] = useState<boolean | null>(initialDone)
  const [note, setNote] = useState(initialNote)
  const [value, setValue] = useState<number | null>(initialValue)
  const measure = a.metric ? a.ex.measure! : null
  const missing = logMissing(a.ex, done, note, value)
  const yes = done === true
  const no = done === false

  // Voice sets yes or not today if that was said, and adds the note; nothing is saved until Log it.
  const voice = useVoice('log', (f) => {
    if (f.done !== null && !(f.done && onPhotos)) setDone(f.done)
    if (f.note) setNote((cur) => (cur.trim() ? `${cur.trim()} ${f.note}` : f.note!))
  })
  const status = voiceStatus(voice.state)
  // Pressed while the mic is on: stop, let the note fill in, then log (the user's request, Dec 11).
  const submit = useAfterVoice(voice, () => {
    if (done !== null && !missing) onSubmit(done, note, done ? value : null)
  })

  const pick = (v: boolean) => () => {
    haptic(v ? 'yes' : 'no')
    if (v && onPhotos) return onPhotos()
    setDone(v)
  }

  const strip: { h: number; bg: string; bd: string; bs: string; label: string; labelColor: string; labelWeight: number }[] = [
    ...a.logBase.map((b) => ({
      h: 40,
      bg: b.done ? C.green : C.miss,
      bd: b.done ? C.green : C.miss,
      bs: 'solid',
      label: b.label,
      labelColor: C.ink2,
      labelWeight: 400,
    })),
    {
      h: 56,
      bg: yes ? C.green : no ? C.miss : 'transparent',
      bd: yes ? C.green : no ? C.miss : C.green,
      bs: 'solid',
      label: yesterday ? 'yesterday' : 'today',
      labelColor: C.greenText,
      labelWeight: 600,
    },
  ]
  while (strip.length < WINDOW) strip.push({ h: 40, bg: 'transparent', bd: '#B9B3A6', bs: 'dashed', label: '', labelColor: C.ink2, labelWeight: 400 })

  const preview = logPreview(a, done)
  // While the mic is on, the words may still fill in what's missing, so the button stays live.
  const blocked = missing !== null && !submit.busy
  const prompt = no ? 'What got in the way?' : PHASE_PROMPTS[a.phase] || 'How it went, what got in the way'
  const canClear = a.loggedToday && !a.complete

  return (
    <div style={{ ...screenRoot, position: 'relative', overflow: 'clip' }}>
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          right: 14,
          top: 0,
          fontSize: 140,
          fontWeight: 400,
          lineHeight: 1,
          letterSpacing: -5,
          ...serif,
          color: '#CBC4B5',
          pointerEvents: 'none',
          userSelect: 'none',
        }}
      >
        {a.dayNum}
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: measure ? 20 : 26, padding: `${TOP} 24px ${measure ? 16 : 24}px`, flex: 1, position: 'relative' }}>
        <button onClick={onBack} aria-label="Back" style={roundIconButton}>
          <BackIcon />
        </button>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: measure ? 18 : 30 }}>
          <span style={eyebrow}>
            Day {a.dayNum}/65 · {a.phase}
          </span>
          <h1 style={{ margin: 0, fontSize: 32, fontWeight: 500, lineHeight: 1.15, color: C.ink, textWrap: 'balance' }}>{a.title}</h1>
          <span style={{ fontSize: 14, color: C.ink2 }}>
            {formatDay(today)}
            {yesterday ? ' · yesterday' : ''}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
            {strip.map((seg, k) => (
              <div key={k} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <span
                  style={{
                    width: '100%',
                    height: seg.h,
                    borderRadius: 6,
                    boxSizing: 'border-box',
                    background: seg.bg,
                    border: `1.5px ${seg.bs} ${seg.bd}`,
                    transition: 'background-color 260ms ease, border-color 260ms ease',
                    animation: `growY 360ms ${ease} ${120 + 40 * k}ms both`,
                    transformOrigin: '50% 100%',
                  }}
                />
                <span style={{ fontSize: 10, minHeight: 14, color: seg.labelColor, fontWeight: seg.labelWeight }}>{seg.label}</span>
              </div>
            ))}
          </div>
          <span style={{ fontSize: 13, color: C.ink2 }}>
            Last {WINDOW} scheduled days · <span style={{ fontWeight: 600, color: no ? C.red : C.greenText }}>{preview.line}</span>
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span style={{ fontSize: 18, fontWeight: 500 }}>Did you do it?</span>
          <div style={{ display: 'flex', gap: 12 }}>
            <ChoiceButton pressed={yes} onClick={pick(true)} bg={yes ? C.green : C.card} fg={yes ? '#FFFFFF' : C.ink} bd={yes ? C.green : C.card}>
              <CheckIcon size={26} width={2.4} />
              Yes
            </ChoiceButton>
            <ChoiceButton pressed={no} onClick={pick(false)} bg={no ? C.red : C.card} fg={no ? '#FFFFFF' : C.ink} bd={no ? C.red : C.card}>
              <CrossIcon size={26} width={2.4} />
              {yesterday ? 'No' : 'Not today'}
            </ChoiceButton>
          </div>
        </div>

        {yes && measure && <MeasureQuestion measure={measure} value={value} onChange={setValue} last={lastAnswer(a, today)} target={a.target} down={a.down} size={tapSize(a.ex.ramp)} />}

        {no && a.ex.why && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingLeft: 14, borderLeft: `2px solid ${C.rule}`, animation: `riseIn 320ms ${ease} both` }}>
            <span style={{ fontSize: 12, color: C.ink2 }}>Why you started</span>
            <span style={{ fontSize: 17, fontStyle: 'italic', lineHeight: 1.35, color: C.ink, ...serif }}>{a.ex.why}</span>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label htmlFor="log-note" style={{ fontSize: 15, fontWeight: 500, lineHeight: 1.3, color: C.ink2 }}>
            A note for future you{yes && measure && <span style={{ fontWeight: 400 }}> (optional)</span>}
          </label>
          <div style={{ position: 'relative' }}>
            <textarea
              id="log-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={measure ? 2 : 3}
              placeholder={yesterday ? prompt.replace('today', 'yesterday') : prompt}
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

      <div style={{ ...stickyBar, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
        <button
          onClick={() => submit.run()}
          disabled={blocked || submit.pending}
          style={{ ...primaryButton, background: blocked ? C.disabledBg : C.green, color: blocked ? C.disabledFg : '#FFFFFF' }}
        >
          {submit.pending ? 'Saving what you said…' : blocked ? MISSING[missing!] : yes ? 'Log it' : no ? 'Log the miss' : 'Stop and log'}
        </button>
        {canClear && (
          <button
            onClick={onClear}
            style={{ minHeight: 44, padding: '0 16px', border: 0, background: 'transparent', color: C.ink2, fontSize: 13, textDecoration: 'underline', cursor: 'pointer' }}
          >
            Clear today’s log
          </button>
        )}
      </div>
    </div>
  )
}

/** The most recent number before `today`, for "Last time". */
function lastAnswer(a: Analysis, today: DateKey): number | null {
  const days = Object.keys(a.ex.logs).filter((d) => d < today && a.ex.logs[d].done && typeof a.ex.logs[d].value === 'number')
  return days.length ? a.ex.logs[days.sort()[days.length - 1]].value! : null
}

/** The number for a Metric habit. It starts empty: the number has to be given. */
function MeasureQuestion({ measure, value, onChange, last, target, down, size: tap }: { measure: string; value: number | null; onChange: (v: number | null) => void; last: number | null; target: number | null; down: boolean; size: number }) {
  const stepButton = (n: number, text: string, name: string, size: number) => (
    <button
      type="button"
      onClick={() => {
        haptic('tick')
        onChange(Math.min(MAX_VALUE, Math.max(0, round2((value ?? 0) + n))))
      }}
      aria-label={name}
      style={{ width: 52, height: 52, flexShrink: 0, borderRadius: 999, border: `1.5px solid ${C.rule}`, background: 'transparent', color: C.ink, fontSize: size, fontWeight: size < 20 ? 500 : 400, cursor: 'pointer' }}
    >
      {text}
    </button>
  )
  const bigSteps = Math.max(last ?? 0, value ?? 0, target ?? 0) >= 10
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, animation: `riseIn 320ms ${ease} both` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
        <label htmlFor="log-value" style={{ fontSize: 18, fontWeight: 500 }}>
          {measure}
        </label>
        <span style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'baseline', gap: '0 10px', textAlign: 'right' }}>
          {last !== null && target === null && <span style={{ fontSize: 12, color: C.ink2 }}>Last time: {last}</span>}
          {target !== null && <span style={{ fontSize: 15, fontWeight: 500, color: C.greenText, whiteSpace: 'nowrap' }}>Target: {down ? 'at most ' : ''}{target}</span>}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, padding: 8, background: C.card, borderRadius: 18 }}>
        {bigSteps && stepButton(-5, '−5', 'Five fewer', 14)}
        {stepButton(-tap, '−', tap === 1 ? 'One fewer' : `${tap} fewer`, 22)}
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          {/* Tap the number to type it: quicker than + for something like 45 minutes. */}
          <NumberInput
            id="log-value"
            value={value}
            onChange={onChange}
            placeholder="–"
            style={{ width: '100%', boxSizing: 'border-box', border: 0, padding: 0, borderRadius: 8, background: 'transparent', textAlign: 'center', fontSize: 44, lineHeight: 1, fontWeight: 500, color: C.ink, ...serif }}
          />
        </span>
        {stepButton(tap, '+', tap === 1 ? 'One more' : `${tap} more`, 22)}
        {bigSteps && stepButton(5, '+5', 'Five more', 14)}
      </div>
    </div>
  )
}

function ChoiceButton({ pressed, onClick, bg, fg, bd, children }: { pressed: boolean; onClick: () => void; bg: string; fg: string; bd: string; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={pressed}
      style={{
        flex: 1,
        minHeight: 88,
        borderRadius: 18,
        border: `1.5px solid ${bd}`,
        background: bg,
        color: fg,
        fontSize: 17,
        fontWeight: 500,
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
      }}
    >
      {children}
    </button>
  )
}
