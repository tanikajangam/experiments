// Home: Ready to decide, Today, the four tiers, Decided, and the New Experiment bar with the bell.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { TIERS, addDays, analyze, canLogYesterday, formatDay, formatDayLong, groupByTime, partOfDay, type Analysis, type DateKey, type Segment } from '../lib/consistency.ts'
import { format12, toMinutes } from '../lib/dial.ts'
import { store, useStore } from '../store.ts'
import { BellIcon, C, CameraIcon, CheckIcon, CrossIcon, PlusIcon, ease, eyebrow, haptic, screenRoot, sectionHeading, serif, TOP_HEADING } from '../ui.tsx'
import { askForReminders } from '../lib/push.ts'
import { BellDial, type DialPhase } from './BellDial.tsx'

const EMPTY_LINES: Record<string, string> = {
  new: 'Nothing new brewing. Room for a fresh experiment.',
  inconsistent: 'Nothing wobbling. Suspiciously steady.',
  semi: 'Nothing halfway there. Yet.',
  mature: 'Nothing on autopilot yet. Give it a few weeks.',
}

export function segmentColours(seg: Segment): { background: string; borderColor: string } {
  switch (seg.kind) {
    case 'done':
      return { background: C.green, borderColor: C.green }
    case 'missed':
      return { background: C.miss, borderColor: C.miss }
    case 'today':
      return { background: 'transparent', borderColor: C.green }
    default:
      return { background: 'transparent', borderColor: '#A9A295' }
  }
}

interface Props {
  today: DateKey
  flash: { id: string; text: string } | null
  dialStartsOpen?: boolean
  onOpen: (id: string) => void
  /** The check and the x both open the Log screen, with that answer picked. */
  onYes: (id: string) => void
  onNo: (id: string) => void
  onEdit: (id: string) => void
  onDecide: (id: string) => void
  onCreate: () => void
  /** Opens the Log screen for yesterday. */
  onYesterday?: (id: string, done: boolean) => void
}

const addDaysBack = (day: DateKey) => addDays(day, -1)
const roundButton = (yes: boolean): CSSProperties => ({
  width: 44,
  height: 44,
  flexShrink: 0,
  borderRadius: 999,
  border: yes ? 0 : `1.5px solid ${C.rule}`,
  background: yes ? C.green : 'transparent',
  color: yes ? '#FFFFFF' : C.ink2,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
})

const headerRow: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }
const headerNote: CSSProperties = { fontSize: 11, color: C.ink2, textAlign: 'right' }
const emptyLine: CSSProperties = { margin: 0, fontSize: 16, fontStyle: 'italic', color: C.ink2, padding: '2px 0', ...serif }
const section: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10 }

export function Home({ today, flash, dialStartsOpen, onOpen, onYes, onNo, onEdit, onDecide, onCreate, onYesterday }: Props) {
  const { experiments, reminder } = useStore()
  const analyzed = experiments.map((ex) => analyze(ex, today))

  const [dial, setDial] = useState<DialPhase>(dialStartsOpen ? 'open' : 'closed')
  const dialTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(dialTimer.current), [])
  const toggleDial = () => {
    if (dial === 'open') {
      // Inside the tap, so iOS will show the permission prompt (once).
      if (reminder.on) askForReminders()
      setDial('closing')
      window.clearTimeout(dialTimer.current)
      dialTimer.current = window.setTimeout(() => setDial((p) => (p === 'closing' ? 'closed' : p)), 320)
    } else if (dial === 'closed') {
      haptic('open')
      setDial('open')
    }
  }

  const yesterday = onYesterday ? analyzed.filter((a) => canLogYesterday(a.ex, today)) : []
  const ready = analyzed.filter((a) => a.readyToDecide)
  const decided = analyzed.filter((a) => a.decided)
  const todayList = analyzed.filter((a) => a.dueToday && !a.complete)
  const loggedCount = todayList.filter((a) => a.loggedToday).length
  const todayNote =
    todayList.length === 0 ? 'Nothing scheduled today.' : loggedCount === todayList.length ? 'All logged. Go live your life.' : ''
  const groups = groupByTime(todayList, usePartOfDay())
  const [sections, setSections] = useState(() => store.sections(today))
  const toggleSection = (id: string, open: boolean) => {
    store.setSection(id, open, today)
    setSections((s) => ({ ...s, [id]: open }))
  }
  const row = (a: Analysis, first: boolean) => (
    <TodayRow key={a.ex.id} a={a} first={first} delta={flash && flash.id === a.ex.id ? flash.text : a.standingText} onOpen={onOpen} onYes={onYes} onNo={onNo} onEdit={onEdit} />
  )
  const bellLabel = reminder.on ? `Daily reminder, ${format12(toMinutes(reminder.time))}` : 'Daily reminder, off'

  return (
    <div style={{ ...screenRoot, position: 'relative' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22, padding: `${TOP_HEADING} 24px 24px`, flex: 1, position: 'relative' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={eyebrow}>{formatDayLong(today)}</span>
          <h1 style={{ margin: 0, fontSize: 34, fontWeight: 500, lineHeight: 1.2, color: C.headA }}>
            Tanki’s <span style={{ color: C.headB }}>Experiments</span>
          </h1>
        </div>

        {ready.length > 0 && (
          <section style={section}>
            <div style={headerRow}>
              <h2 style={sectionHeading}>Ready to decide</h2>
              <span style={headerNote}>65 days done</span>
            </div>
            {ready.map((a) => (
              <article
                key={a.ex.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  padding: '12px 14px',
                  background: C.card,
                  borderRadius: 16,
                  border: `1.5px solid ${C.green}`,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                  <button
                    onClick={() => onOpen(a.ex.id)}
                    style={{ minHeight: 32, textAlign: 'left', border: 0, background: 'transparent', padding: 0, fontSize: 15, fontWeight: 500, color: C.ink, cursor: 'pointer' }}
                  >
                    {a.title}
                  </button>
                  <span style={{ fontSize: 12, color: C.ink2 }}>
                    {a.overallPct} done · {a.doneTotal}/{a.dueTotal} scheduled days
                  </span>
                </div>
                <button
                  onClick={() => onDecide(a.ex.id)}
                  style={{ minHeight: 44, padding: '0 18px', borderRadius: 999, border: 0, background: C.green, color: '#FFFFFF', fontSize: 14, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap' }}
                >
                  Decide
                </button>
              </article>
            ))}
          </section>
        )}

        {/* Not in the prototype (see CLAUDE.md): the grace period for yesterday's blanks, until midnight. */}
        {yesterday.length > 0 && (
          <section style={section} aria-label="Yesterday">
            <div style={headerRow}>
              <h2 style={sectionHeading}>Yesterday</h2>
              <span style={headerNote}>Not logged · you have until midnight</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', background: C.card, borderRadius: 16, overflow: 'hidden' }}>
              {yesterday.map((a, i) => (
                <div key={a.ex.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px 10px 14px', borderTop: i === 0 ? 0 : `1px solid ${C.ground}` }}>
                  <div style={{ flex: 1, minWidth: 0, minHeight: 44, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 2 }}>
                    <span style={{ fontSize: 15, fontWeight: 500, color: C.ink, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{a.title}</span>
                    <span style={{ fontSize: 12, color: C.ink2 }}>{formatDay(addDaysBack(today))}</span>
                  </div>
                  <button onClick={() => onYesterday!(a.ex.id, false)} aria-label={`Didn’t do it yesterday: ${a.title}`} style={roundButton(false)}>
                    <CrossIcon />
                  </button>
                  <button onClick={() => onYesterday!(a.ex.id, true)} aria-label={`Did it yesterday: ${a.title}`} style={roundButton(true)}>
                    <CheckIcon />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        <section style={section}>
          <div style={headerRow}>
            <h2 style={sectionHeading}>Today</h2>
            <span style={headerNote}>{todayList.length ? `${loggedCount}/${todayList.length} logged` : ''}</span>
          </div>
          {todayNote && <p style={emptyLine}>{todayNote}</p>}
          {todayList.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', background: C.card, borderRadius: 16, overflow: 'hidden' }}>
              {groups
                ? groups.map((g, i) => {
                    const id = `today:${g.id ?? 'any'}`
                    // The group just logged stays open, so the new standing on its row is seen.
                    const open = sections[id] ?? (g.open || g.items.some((a) => a.ex.id === flash?.id))
                    return (
                      <div key={id} role="group" aria-label={g.name} style={{ borderTop: i === 0 ? 0 : `1px solid ${C.ground}` }}>
                        <SectionToggle open={open} onToggle={() => toggleSection(id, !open)} note={`${g.logged}/${g.items.length}`} padding="0 14px">
                          <h3 style={{ margin: 0, fontSize: 13, fontWeight: 600, color: C.headA }}>{g.name}</h3>
                        </SectionToggle>
                        {open && g.items.map((a) => row(a, false))}
                      </div>
                    )
                  })
                : todayList.map((a, i) => row(a, i === 0))}
            </div>
          )}
        </section>

        {/* Closed to a heading and a count until tapped (Dec 25): Today is the list to act on. */}
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {TIERS.map((t, k) => {
            const items = analyzed.filter((a) => a.tier === t.id && !a.complete)
            const id = `tier:${t.id}`
            const open = sections[id] ?? false
            return (
              <section key={t.id} style={{ display: 'flex', flexDirection: 'column', paddingBottom: open ? 14 : 0 }}>
                <SectionToggle open={open} onToggle={() => toggleSection(id, !open)} note={open ? t.rule : String(items.length)}>
                  <h2 style={sectionHeading}>{t.name}</h2>
                </SectionToggle>
                {!open ? null : items.length === 0 ? (
                  <p style={emptyLine}>{EMPTY_LINES[t.id]}</p>
                ) : (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      background: C.card,
                      borderRadius: 16,
                      overflow: 'hidden',
                      animation: `riseIn 420ms ${ease} ${120 + 70 * k}ms both`,
                    }}
                  >
                    {items.map((a, i) => (
                      <button
                        key={a.ex.id}
                        onClick={() => onOpen(a.ex.id)}
                        aria-label={`${a.title}, ${a.standingText}, ${a.dayLine}`}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                          width: '100%',
                          boxSizing: 'border-box',
                          padding: '12px 14px',
                          border: 0,
                          borderTop: i ? `1px solid ${C.ground}` : 0,
                          background: 'transparent',
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
                          <span style={{ fontSize: 15, fontWeight: 500, color: C.ink, lineHeight: 1.3, overflowWrap: 'anywhere' }}>
                            {a.title}
                          </span>
                          <span style={{ fontSize: 12, color: C.ink2, whiteSpace: 'nowrap' }}>{a.dayLine}</span>
                        </span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ display: 'flex', gap: 3, flex: 1 }}>
                            {a.segments.map((seg, j) => (
                              <span
                                key={j}
                                style={{
                                  flex: 1,
                                  height: 12,
                                  borderRadius: 3,
                                  boxSizing: 'border-box',
                                  ...segmentColours(seg),
                                  borderWidth: 1.5,
                                  borderStyle: 'solid',
                                  transformOrigin: '50% 100%',
                                  animation: `growY 360ms ${ease} ${180 + 45 * j}ms both`,
                                }}
                              />
                            ))}
                          </span>
                          <span style={{ fontSize: 16, fontWeight: 500, color: C.greenText, minWidth: 40, textAlign: 'right', ...serif }}>
                            {a.pctLabel}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )
          })}
        </div>

        {decided.length > 0 && (
          <section style={section}>
            <h2 style={{ ...sectionHeading, color: C.ink2 }}>Decided</h2>
            {decided.map((a) => (
              <div
                key={a.ex.id}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '6px 14px', borderRadius: 14, border: `1.5px solid ${C.rule}` }}
              >
                <button
                  onClick={() => onOpen(a.ex.id)}
                  style={{ minHeight: 44, textAlign: 'left', border: 0, background: 'transparent', padding: 0, fontSize: 14, color: C.ink, cursor: 'pointer' }}
                >
                  {a.title}
                </button>
                <span style={{ fontSize: 12, fontWeight: 500, color: a.ex.decision?.outcome === 'keep' ? C.greenText : C.red }}>
                  {a.decisionLine}
                </span>
              </div>
            ))}
          </section>
        )}
      </div>

      <div style={{ position: 'sticky', bottom: 0, padding: '12px 24px max(24px, env(safe-area-inset-bottom))', background: C.ground }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, position: 'relative', zIndex: 1 }}>
          <button
            onClick={onCreate}
            style={{
              flex: 1,
              minHeight: 56,
              padding: '0 20px',
              borderRadius: 999,
              border: 0,
              background: C.green,
              color: '#FFFFFF',
              fontSize: 18,
              fontWeight: 500,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
            }}
          >
            <PlusIcon />
            New Experiment
          </button>
          <button
            onClick={toggleDial}
            aria-label={bellLabel}
            aria-expanded={dial === 'open'}
            style={{
              width: 56,
              height: 56,
              flexShrink: 0,
              borderRadius: 999,
              border: 0,
              background: C.green,
              color: '#FFFFFF',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <BellIcon off={!reminder.on} />
          </button>
        </div>
        {dial !== 'closed' && <BellDial phase={dial} reminder={reminder} onToggle={toggleDial} />}
      </div>
    </div>
  )
}

/** The part of the day now, kept current while Home is open. */
function usePartOfDay() {
  const now = () => partOfDay(new Date().getHours())
  const [part, setPart] = useState(now)
  useEffect(() => {
    const check = () => setPart(now())
    const timer = window.setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return part
}

/** A heading that opens and closes what's under it, with a count or rule and an arrow on the right. */
function SectionToggle({ open, onToggle, note, padding = 0, children }: { open: boolean; onToggle: () => void; note: string; padding?: string | number; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 44, boxSizing: 'border-box', padding, border: 0, background: 'transparent', color: C.ink2, textAlign: 'left', cursor: 'pointer' }}
    >
      <span style={{ flex: 1 }}>{children}</span>
      <span style={{ fontSize: 12 }}>{note}</span>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d={open ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
      </svg>
    </button>
  )
}

function TodayRow({
  a,
  first,
  delta,
  onOpen,
  onYes,
  onNo,
  onEdit,
}: {
  a: Analysis
  first: boolean
  delta: string
  onOpen: (id: string) => void
  onYes: (id: string) => void
  onNo: (id: string) => void
  onEdit: (id: string) => void
}) {
  const logged = a.loggedToday
  const didIt = logged && a.todayResult === 'Yes'
  const sub = logged
    ? `${a.dayLine}${a.todayValue ? ` · ${a.todayValue}` : ''}`
    : a.picture
      ? `${a.finalDay ? 'Final day' : a.dayLine} · ${a.photosToday}/${a.photoTarget} photos`
      : `${a.finalDay ? 'Final day' : a.dayLine} · ${a.target === null ? a.standingText : `Target ${a.target}`}`
  const id = a.ex.id
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px 10px 14px', borderTop: first ? 0 : `1px solid ${C.ground}` }}>
      <button
        onClick={() => onOpen(id)}
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 44,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 2,
          textAlign: 'left',
          border: 0,
          background: 'transparent',
          padding: 0,
          cursor: 'pointer',
        }}
      >
        <span style={{ fontSize: 15, fontWeight: 500, color: C.ink, lineHeight: 1.3, overflowWrap: 'anywhere' }}>
          {a.title}
        </span>
        <span style={{ fontSize: 12, color: a.finalDay && !logged ? C.red : C.ink2 }}>{sub}</span>
      </button>
      {!logged && a.picture ? (
        // Picture habit: the camera replaces the x and the check. Like them it opens the log page, which
        // shows how many photos and what to note before the camera opens (the user's request, Dec 25).
        <button
          onClick={() => onEdit(id)}
          aria-label={`Take a photo: ${a.title}`}
          style={{
            width: 44,
            height: 44,
            flexShrink: 0,
            borderRadius: 999,
            border: 0,
            background: C.green,
            color: '#FFFFFF',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <CameraIcon size={20} />
        </button>
      ) : !logged ? (
        <>
          <button
            onClick={() => onNo(id)}
            aria-label={`Not today: ${a.title}`}
            style={{
              width: 44,
              height: 44,
              flexShrink: 0,
              borderRadius: 999,
              border: `1.5px solid ${C.rule}`,
              background: 'transparent',
              color: C.ink2,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <CrossIcon />
          </button>
          <button
            onClick={() => onYes(id)}
            aria-label={`Done today: ${a.title}`}
            style={{
              width: 44,
              height: 44,
              flexShrink: 0,
              borderRadius: 999,
              border: 0,
              background: C.green,
              color: '#FFFFFF',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <CheckIcon />
          </button>
        </>
      ) : (
        <button
          onClick={() => onEdit(id)}
          aria-label={`Edit today’s log: ${a.title}`}
          style={{
            minHeight: 44,
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            justifyContent: 'center',
            gap: 1,
            border: 0,
            background: 'transparent',
            padding: '0 2px',
            cursor: 'pointer',
            animation: 'badgeIn 280ms ease-out both',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 500, color: didIt ? C.greenText : C.red }}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path
                d={didIt ? 'M20 6 9 17l-5-5' : 'M18 6 6 18M6 6l12 12'}
                style={{ strokeDasharray: 24, animation: 'drawCheck 420ms cubic-bezier(0.6, 0, 0.2, 1) 120ms both' }}
              />
            </svg>
            {didIt ? 'Done' : 'Missed'}
          </span>
          <span style={{ fontSize: 13, color: C.ink2, ...serif }}>{delta}</span>
        </button>
      )}
    </div>
  )
}
