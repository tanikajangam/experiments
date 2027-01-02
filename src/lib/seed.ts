// The prototype's seed data (design/prototype.dc.html, `seed`), built relative to `today`.
// Used by the tests and, until step 4, by the store.
import type { StoredExperiment } from '../store.ts'
import { addDays, occasions, weekday, type DateKey, type DayLog, type TimeOfDay, type Weekday } from './consistency.ts'

interface SeedNote {
  /** 0 = the most recent past scheduled day, 1 = the one before, … */
  ago: number
  text: string
}

export function seed(today: DateKey): StoredExperiment[] {
  const mk = (
    id: string,
    title: string,
    days: Weekday[],
    ago: number,
    missedFromEnd: number[],
    where: string,
    why: string,
    notes: SeedNote[],
    todayDone?: boolean,
  ): StoredExperiment => {
    const ex: StoredExperiment = {
      id,
      title,
      scheduleDays: days,
      startDate: addDays(today, -ago),
      where,
      why,
      tracking: 'check',
      logs: {},
    }
    const all = occasions(ex, today)
    const past = all.filter((d) => d < today)
    past.forEach((d, i) => {
      ex.logs[d] = { done: !missedFromEnd.includes(past.length - 1 - i), note: '' }
    })
    for (const n of notes) {
      const d = past[past.length - 1 - n.ago]
      if (d && ex.logs[d]) ex.logs[d].note = n.text
    }
    if (todayDone !== undefined && all.includes(today)) ex.logs[today] = { done: todayDone, note: '' }
    return ex
  }

  const every = [0, 1, 2, 3, 4, 5, 6]
  const sinceMonday = (weekday(today) + 6) % 7
  return [
    mk('meals', 'Eat 3 meals a day', every, Math.min(3, sinceMonday), [1], 'Home and at work', 'Stop skipping lunch and crashing at 4 pm.', [
      { ago: 0, text: 'Breakfast, lunch at my desk, dinner with my bf.' },
      { ago: 1, text: 'Back-to-back meetings, only ate once.' },
    ]),
    mk('retainer', 'Wear retainer', every, 27, [0, 1, 3, 5, 9, 10, 14, 15, 18, 22], 'Bedroom, before sleep', 'Keep my teeth where the braces put them.', [
      { ago: 2, text: 'In before the lights went off.' },
      { ago: 3, text: 'Fell asleep on the sofa.' },
      { ago: 4, text: 'Case is by the toothbrush now.' },
      { ago: 6, text: 'Tight in the morning.' },
      { ago: 7, text: 'Easier than last week.' },
    ]),
    mk('gym', 'Gym session', [1, 3, 4], 38, [1, 4, 9], 'Gym near work', 'Feel strong and sleep better.', [
      { ago: 0, text: 'Legs. Felt strong.' },
    ]),
    mk('wake', 'Wake up at 5:30', [1, 2, 3, 4, 5], 60, [11, 19, 30], 'Home', '', [], true),
    mk('stretch', 'Stretch before bed', every, 64, [2, 9, 15, 16, 31, 40, 52], 'Bedroom floor', 'Wind down without my phone.', [
      { ago: 0, text: 'Did not even think about it, just did it.' },
    ]),
    mk('grandma', 'Call grandma', [2, 6], 49 + sinceMonday, [3], 'Walk home from work', '', []),
  ]
}

/**
 * &more=1 on a start link: the seed with times of day, plus one Metric, an Ombre each way and one picture habit,
 * to look at every kind of row. Made up, like the rest of the seed.
 */
export function seedMore(today: DateKey): StoredExperiment[] {
  const times: Record<string, TimeOfDay> = { wake: 'morning', gym: 'evening', retainer: 'evening', stretch: 'evening', grandma: 'afternoon' }
  const every = [0, 1, 2, 3, 4, 5, 6]
  const base = { scheduleDays: every, why: '', tracking: 'metric' as const }
  const ago = (n: number) => addDays(today, -n)
  const days = <T,>(values: T[], log: (v: T) => DayLog) => Object.fromEntries(values.map((v, i) => [ago(values.length - i), log(v)]))
  return [
    ...seed(today).map((ex) => ({ ...ex, timeOfDay: times[ex.id] ?? null })),
    {
      ...base, id: 'outreach', title: 'Cold outreach', startDate: ago(8), measure: '# of messages', timeOfDay: 'afternoon', where: 'After lunch, one message before I open my email',
      ramp: { start: 1, step: 1, every: 3, max: 5, from: ago(8) },
      logs: days<[number | null, number, string]>([[1, 1, ''], [1, 1, 'Wrote to a founder'], [2, 1, ''], [1, 2, 'Only one today'], [2, 2, ''], [null, 0, 'Travelling'], [3, 2, ''], [2, 2, 'Got a reply']], ([value, target, note]) =>
        value === null ? { done: false, note } : { done: true, note, value, target }),
    },
    {
      ...base, id: 'coffee', title: 'Less coffee', startDate: ago(9), measure: 'Cups of coffee', timeOfDay: 'morning', where: 'Water first, then one cup with breakfast',
      ramp: { start: 4, step: 1, every: 5, max: 1, down: true, from: ago(9) },
      logs: days<[number, number]>([[4, 4], [3, 4], [5, 4], [4, 4], [4, 4], [3, 4], [3, 3], [4, 3], [2, 3]], ([value, target]) => ({ done: true, note: '', value, target })),
    },
    {
      ...base, id: 'water', title: 'Drink water', startDate: ago(5), measure: 'Litres', where: 'Fill the bottle when I sit down and again at lunch',
      logs: days([1.5, 2, 2.25, 1.75, 2.5], (value) => ({ done: true, note: '', value })),
    },
    { ...base, id: 'timetable', title: 'Make a timetable', startDate: ago(3), tracking: 'picture', photoTarget: 2, photos: [], timeOfDay: 'morning', where: 'With my coffee: the plan, then the finished day', logs: {} },
  ]
}
