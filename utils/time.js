// Time & calendar helpers — minutes-from-midnight is the canonical unit.

// Per-weekday schedule (0 = Sunday … 6 = Saturday). Each day has its own
// open/close time and a closed flag, so the barbershop can run different
// hours (or be shut) on any day of the week.
export const DEFAULT_DAY_HOURS = { open: 9 * 60, close: 19 * 60, closed: false }

export const DEFAULT_HOURS = {
  stepMin: 15,            // slot grid step (shared across all days)
  blockMin: 30,           // default manual block length
  days: [0, 1, 2, 3, 4, 5, 6].map(dow => ({ ...DEFAULT_DAY_HOURS, closed: dow === 0 })), // Sunday closed by default
}

// Meal breaks (lunch / dinner) — preset times, ON by default, and only apply
// when the day's opening hours actually cross that window.
export const DEFAULT_BREAKS = {
  lunch: { start: 13 * 60, end: 14 * 60 },
  dinner: { start: 20 * 60, end: 21 * 60 },
}
export const BREAK_LABELS = { lunch: 'Almoço', dinner: 'Jantar' }

export function normBreak(b, key) {
  const def = DEFAULT_BREAKS[key]
  const start = typeof b?.start === 'number' ? b.start : def.start
  const end = typeof b?.end === 'number' ? b.end : def.end
  return { enabled: b?.enabled !== false, start, end }
}

// Does the break window fall inside the day's opening hours?
export function breakApplies(open, close, br) {
  return br.end > br.start && open < br.end && close > br.start
}

// Enabled breaks that fall inside the day's hours, clipped to open/close.
// Returns [{ key, label, start, end }].
export function activeBreaks(dh) {
  if (!dh || dh.closed) return []
  const out = []
  for (const key of ['lunch', 'dinner']) {
    const br = normBreak(dh[key], key)
    if (br.enabled && breakApplies(dh.open, dh.close, br)) {
      out.push({ key, label: BREAK_LABELS[key], start: Math.max(br.start, dh.open), end: Math.min(br.end, dh.close) })
    }
  }
  return out
}

// Safe accessor — always returns a full { open, close, closed, lunch, dinner } object.
export function dayHoursFor(hours, dow) {
  const d = hours?.days?.[dow]
  if (d && typeof d.open === 'number' && typeof d.close === 'number') {
    return { open: d.open, close: d.close, closed: !!d.closed, lunch: normBreak(d.lunch, 'lunch'), dinner: normBreak(d.dinner, 'dinner') }
  }
  const def = DEFAULT_HOURS.days[dow]
  return { ...def, lunch: normBreak(null, 'lunch'), dinner: normBreak(null, 'dinner') }
}

// Special-date override (e.g. Christmas) — { id, date:'YYYY-MM-DD', label, closed, open, close }.
export function specialDayFor(hours, dateStr) {
  return (hours?.specialDays || []).find(s => s?.date === dateStr) || null
}

// Resolved hours for ONE calendar date: a special-date override wins over the
// normal weekly schedule ("horário normal"). Returns { open, close, closed, special, label }.
export function hoursForDate(hours, dateStr) {
  const sp = specialDayFor(hours, dateStr)
  if (sp) {
    const closed = !!sp.closed || !(typeof sp.open === 'number' && typeof sp.close === 'number' && sp.close > sp.open)
    return {
      open: sp.open ?? 0, close: sp.close ?? 0, closed, special: true, label: sp.label || 'Horário especial',
      lunch: normBreak(sp.lunch, 'lunch'), dinner: normBreak(sp.dinner, 'dinner'),
    }
  }
  const [y, m, d] = dateStr.split('-').map(Number)
  return { ...dayHoursFor(hours, new Date(y, m - 1, d).getDay()), special: false, label: '' }
}

export function minToHHMM(min) {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function hhmmToMin(s) {
  const [h, m] = String(s).split(':').map(Number)
  return h * 60 + (m || 0)
}

export function dateToStr(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// Parse a 'YYYY-MM-DD' string back into a local Date (midnight).
export function strToDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(d, n) {
  const c = new Date(d)
  c.setDate(c.getDate() + n)
  return c
}

export function nowMin() {
  const n = new Date()
  return n.getHours() * 60 + n.getMinutes()
}

const WEEKDAYS_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const MONTHS_PT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

export function weekdayShort(d) {
  return WEEKDAYS_PT[d.getDay()]
}

export function formatDayLabel(dateStr) {
  const dt = strToDate(dateStr)
  return `${dt.getDate()} ${MONTHS_PT[dt.getMonth()]}`
}

export function formatDayLong(dateStr) {
  const dt = strToDate(dateStr)
  return `${WEEKDAYS_PT[dt.getDay()]}, ${dt.getDate()} de ${MONTHS_PT[dt.getMonth()]} ${dt.getFullYear()}`
}

// Do two [start,end) intervals overlap?
export function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd
}

// Is a proposed booking [start, start+dur) free given the day's active holds?
export function isSlotFree(startMin, durationMin, dayHolds) {
  const end = startMin + durationMin
  return !dayHolds.some(h => overlaps(startMin, end, h.startMin, h.endMin))
}

// Build a day's slot grid: every `stepMin` minutes between `open` and `close`.
// Pass the RESOLVED day hours (dayHoursFor) merged with the shared stepMin.
export function buildSlots({ open, close, stepMin }) {
  const slots = []
  for (let t = open; t < close; t += stepMin) slots.push(t)
  return slots
}

// Gap protection for CLIENT bookings: hide free slots that would leave gaps
// too small for another service and so cost the barber a client that day.
// For each free stretch of the day (between opening/closing, holds and breaks)
// every candidate is scored by how many `unit`-minute services still fit
// before + after it; only the best-scoring candidates of each stretch stay.
// Always keeps at least one slot per stretch where the service fits.
// slots: [{ t, free }] · busy: [[start, end], …] · returns the filtered slots.
export function gapSafeSlots(slots, { open, close, busy, duration, unit }) {
  const iv = (busy || [])
    .map(([s, e]) => [Math.max(open, s), Math.min(close, e)])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0])
  const windows = []
  let cur = open
  for (const [s, e] of iv) {
    if (s > cur) windows.push([cur, s])
    cur = Math.max(cur, e)
  }
  if (close > cur) windows.push([cur, close])

  const u = Math.max(5, unit || duration || 30)
  const fit = len => Math.max(0, Math.floor(len / u))
  const score = new Map()
  const best = new Map()
  for (const s of slots) {
    if (!s.free) continue
    const w = windows.findIndex(([ws, we]) => s.t >= ws && s.t + duration <= we)
    if (w < 0) continue
    const [ws, we] = windows[w]
    const sc = fit(s.t - ws) + fit(we - s.t - duration)
    score.set(s.t, [w, sc])
    if (!best.has(w) || sc > best.get(w)) best.set(w, sc)
  }
  return slots.filter(s => {
    if (!s.free) return true
    const x = score.get(s.t)
    return !x || x[1] === best.get(x[0])
  })
}

// Active (non-cancelled) holds for a given date, from a full holds list.
// Optionally scoped to ONE barber: a hold with a barberId only blocks that
// barber, so two barbers can be booked at the same time independently. A hold
// WITHOUT a barberId (legacy, from before barbers existed) is ambiguous, so it
// blocks EVERYONE — treating it as "default" only would let it be double-booked.
export function holdsForDate(holds, dateStr, barberId) {
  const want = barberId || 'default'
  return (holds || []).filter(h => h.date === dateStr && (!h.barberId || h.barberId === want))
}

// Monday-first week containing `d` — returns 7 Date objects.
export function weekOf(d) {
  const base = new Date(d)
  const dow = (base.getDay() + 6) % 7 // Mon=0
  const start = addDays(base, -dow)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

// Monday-first month grid for the month containing `d` — array of weeks (7 Dates each),
// including the leading/trailing days of neighbouring months.
export function monthGrid(d) {
  const first = new Date(d.getFullYear(), d.getMonth(), 1)
  const start = weekOf(first)[0]
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0)
  const weeks = []
  let cur = start
  while (cur <= last || weeks.length === 0) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(cur, i)))
    cur = addDays(cur, 7)
  }
  return weeks
}

const MONTHS_LONG_PT = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
export function monthLabel(d) {
  return `${MONTHS_LONG_PT[d.getMonth()]} ${d.getFullYear()}`
}

// Whole days from today until dateStr (0 = today, negative = past).
export function daysUntil(dateStr) {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((strToDate(dateStr) - today) / 86400000)
}

// Is dateStr inside any vacation range [{ start, end }] (inclusive, YYYY-MM-DD)?
export function isVacationDate(vacations, dateStr) {
  return (vacations || []).some(v => v?.start && v?.end && dateStr >= v.start && dateStr <= v.end)
}

export function euros(price) {
  if (price === null || price === undefined) return 'Sob consulta'
  return `${Number(price).toFixed(2).replace('.', ',')}€`
}

export function durationLabel(min) {
  if (!min) return '—'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`
}
