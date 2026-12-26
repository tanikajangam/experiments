// Everything the user has, as one JSON file they can keep: experiments, every log, every decision.
import type { AppState } from '../store.ts'
import { TRIAL_DAYS, type DateKey, type PastSchedule, type Ramp } from './consistency.ts'

export interface ExportFile {
  app: 'Experiments'
  version: 1
  exportedAt: string
  reminder: AppState['reminder']
  experiments: {
    id: string
    title: string
    scheduleDays: number[]
    /** Schedules from before the days were changed, each up to and including `until`. */
    pastSchedules: PastSchedule[]
    startDate: DateKey
    lengthDays: number
    where: string
    why: string
    tracking: string
    photoTarget: number | null
    /** Metric habits: what is counted. Each log's `value` is the number. */
    measure: string | null
    /** Ombre habits: how the target goes up. Each log's `target` is that day's. */
    ramp: Ramp | null
    timeOfDay: string | null
    logs: { day: DateKey; done: boolean; note: string; value?: number; target?: number; loggedNextMorning?: boolean }[]
    /** Picture habits: each photo's record. The images themselves stay in the photos bucket. */
    photos: { day: DateKey; addedOn: DateKey; takenAt: string | null; source: string; file: string }[]
    decision: { outcome: 'keep' | 'drop'; date: DateKey; summary: string; answers: unknown } | null
  }[]
}

export function buildExport(state: Pick<AppState, 'experiments' | 'reminder'>, now: Date): ExportFile {
  return {
    app: 'Experiments',
    version: 1,
    exportedAt: now.toISOString(),
    reminder: state.reminder,
    experiments: state.experiments.map((ex) => ({
      id: ex.id,
      title: ex.title,
      scheduleDays: [...ex.scheduleDays],
      pastSchedules: ex.pastSchedules ?? [],
      startDate: ex.startDate,
      lengthDays: TRIAL_DAYS,
      where: ex.where ?? '',
      why: ex.why ?? '',
      tracking: ex.tracking ?? 'check',
      photoTarget: ex.tracking === 'picture' ? (ex.photoTarget ?? 1) : null,
      measure: ex.measure ?? null,
      ramp: ex.ramp ?? null,
      timeOfDay: ex.timeOfDay ?? null,
      photos: (ex.photos ?? []).map((p) => ({ day: p.day, addedOn: p.addedOn, takenAt: p.takenAt, source: p.source, file: p.path })),
      logs: Object.entries(ex.logs)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([day, l]) => ({ day, done: l.done, note: l.note ?? '', ...(l.value === null || l.value === undefined ? {} : { value: l.value }), ...(typeof l.target === 'number' ? { target: l.target } : {}), ...(l.late ? { loggedNextMorning: true } : {}) })),
      decision: ex.decision
        ? { outcome: ex.decision.outcome, date: ex.decision.date, summary: ex.decision.summary ?? '', answers: ex.decision.answers ?? null }
        : null,
    })),
  }
}

export function exportFileName(today: DateKey): string {
  return `experiments-${today}.json`
}
