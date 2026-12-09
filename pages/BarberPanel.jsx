import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { auth } from '../lib/auth'
import { db } from '../lib/db'
import { triggers } from '../lib/triggers'
import {
  AlertTriangle, ArrowLeftRight, Ban, BellRing, CalendarClock, CalendarDays, CalendarOff, Check, ChevronLeft, ChevronRight,
  Clock, Coffee, Eye, Loader2, Lock, Phone, Plus, Scissors, Star, Unlock, UserRound, UtensilsCrossed, X,
} from 'lucide-react'
import { useBookings, useHolds, useMyRole, useShopHours, STAFF_GROUP, getStaff, barberHours, bookingLimitFor, saveBookingLimit } from '../hooks/useShopData'
import {
  activeBreaks, addDays, buildSlots, dateToStr, hoursForDate, durationLabel, euros, formatDayLabel,
  formatDayLong, holdsForDate, isVacationDate, minToHHMM, monthGrid, monthLabel, nowMin, overlaps, strToDate, weekOf, weekdayShort,
} from '../utils/time'
import WalkInBooking from '../components/WalkInBooking'
import { setClientView } from '../hooks/useClientView'

const WEEK_HEAD = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

const barberOf = b => b.barberId || 'default'

export default function BarberPanel() {
  const { bookings, loading } = useBookings()
  const { holds } = useHolds()
  const { hours, shop } = useShopHours()
  const { role, myStaffId } = useMyRole()
  const isRestricted = role === 'barber' && !!myStaffId

  const [view, setView] = useState('day') // 'day' | 'week' | 'month'
  const [dateStr, setDateStr] = useState(() => dateToStr(new Date()))
  const [barberFilter, setBarberFilter] = useState('all')
  const [selected, setSelected] = useState(null) // booking row for detail sheet
  const [cancelConfirming, setCancelConfirming] = useState(false)
  const [toast, setToast] = useState(null)
  const [busy, setBusy] = useState(false)
  const [walkInOpen, setWalkInOpen] = useState(false)
  const [limitOpen, setLimitOpen] = useState(false)
  const [moveTo, setMoveTo] = useState(null) // new start minute for the selected booking
  const [moveConfirming, setMoveConfirming] = useState(false)
  const [moveError, setMoveError] = useState('')
  const toastTimer = useRef(null)
  const navigate = useNavigate()

  const staff = useMemo(() => getStaff(shop), [shop])
  const panelStaff = isRestricted ? staff.filter(s => s.id === myStaffId) : staff
  const multiBarber = panelStaff.length > 1
  const visibleBookings = useMemo(() => (isRestricted ? bookings.filter(b => barberOf(b) === myStaffId) : bookings), [bookings, isRestricted, myStaffId])
  const visibleHolds = useMemo(() => (isRestricted ? holds.filter(h => (h.barberId || 'default') === myStaffId) : holds), [holds, isRestricted, myStaffId])

  // Reset the double-confirm state whenever a different booking opens.
  useEffect(() => {
    setCancelConfirming(false)
    setMoveTo(null)
    setMoveConfirming(false)
    setMoveError('')
  }, [selected?.id])

  // Times the selected booking can be moved to (same day, same barber): inside
  // the barber's hours, outside breaks, not overlapping any other booking/block.
  const moveOptions = useMemo(() => {
    if (!selected) return []
    const bid = barberOf(selected)
    const member = staff.find(s => s.id === bid) || null
    const dh = hoursForDate(barberHours(hours, member), selected.date)
    if (dh.closed) return []
    const dur = selected.endMin - selected.startMin
    const others = holdsForDate(holds, selected.date, bid).filter(h => !isOwnHold(h, selected))
    const breaks = activeBreaks(dh)
    const isToday = selected.date === dateToStr(new Date())
    const now = nowMin()
    return buildSlots({ open: dh.open, close: dh.close, stepMin: hours.stepMin }).filter(t => {
      const end = t + dur
      if (t === selected.startMin || end > dh.close) return false
      if (isToday && t <= now) return false
      if (others.some(h => overlaps(t, end, h.startMin, h.endMin))) return false
      if (breaks.some(b => overlaps(t, end, b.start, b.end))) return false
      return true
    })
  }, [selected, staff, hours, holds])

  function nudge(dir) {
    if (!selected) return
    const ref = moveTo ?? selected.startMin
    const pick = dir < 0
      ? [...moveOptions].reverse().find(t => t < ref)
      : moveOptions.find(t => t > ref)
    if (pick !== undefined) { setMoveTo(pick); setMoveConfirming(false); setMoveError('') }
  }

  // Move a booking to another time on the same day: claim the new slot, update
  // the booking, then free the old slot.
  async function moveBooking(b, newStart) {
    setBusy(true)
    setMoveError('')
    const bid = barberOf(b)
    const dur = b.endMin - b.startMin
    const newEnd = newStart + dur
    const newHoldId = `hold:${bid}:${b.date}:${newStart}`
    try {
      const fresh = (await db.selectShared('holds', { date: b.date }, { limit: 200 }))
        .filter(h => (!h.barberId || h.barberId === bid) && !isOwnHold(h, b))
      if (fresh.some(h => overlaps(newStart, newEnd, h.startMin, h.endMin))) {
        setMoveError('Esse horário acabou de ser ocupado. Escolhe outro.')
        setMoveConfirming(false)
        setBusy(false)
        return
      }
      const holdData = {
        date: b.date, startMin: newStart, endMin: newEnd, kind: 'booking', barberId: bid,
        serviceName: b.serviceName, startLabel: minToHHMM(newStart), endLabel: minToHHMM(newEnd),
      }
      await db.insertShared('holds', holdData, newHoldId, { groupId: STAFF_GROUP })
      const patch = {
        startMin: newStart, endMin: newEnd,
        startLabel: minToHHMM(newStart), endLabel: minToHHMM(newEnd),
        holdId: newHoldId,
      }
      try {
        await db.updateShared('bookings', b.id, patch)
      } catch (e) {
        await db.deleteShared('holds', newHoldId).catch(() => {})
        throw e
      }
      if (b.holdId && b.holdId !== newHoldId) await db.deleteShared('holds', b.holdId).catch(() => {})
      showToast('Marcação movida', `${b.clientName} · ${b.startLabel} → ${patch.startLabel}`)
      setSelected({ ...b, ...patch })
    } catch {
      setMoveError('Não foi possível mover a marcação. Tenta outro horário.')
      setMoveConfirming(false)
    }
    setBusy(false)
  }

  // ── New-booking alerts go ONLY to approved barbers (set up when the owner
  // approves them). The app owner (who only manages the app) gets none: remove
  // any old alert that was addressed to the owner's own email / phone.
  useEffect(() => {
    if (!auth.isAppOwner()) return
    ;(async () => {
      try {
        const owner = auth.getCurrentUser()
        if (!owner) return
        const ownerEmail = String(owner.email || '').toLowerCase()
        const list = (await triggers.list()) || []
        for (const t of list) {
          if (t.collection !== 'bookings') continue
          const cfg = t.config || {}
          const to = Array.isArray(cfg.to) ? cfg.to.map(x => String(x).toLowerCase()) : []
          const toOwner = t.action === 'email' && ownerEmail && to.length === 1 && to[0] === ownerEmail
          const pushOwner = t.action === 'push' && cfg.target?.userId && cfg.target.userId === owner.id
          if (toOwner || pushOwner) await triggers.remove(t.id).catch(() => {})
        }
      } catch { /* owner-only / best effort */ }
    })()
  }, [])

  // ── In-app real-time alert while the panel is open ──
  // A barber matched to a staff member only sees the alert for their own
  // bookings; the owner (or an unmatched account) sees every booking.
  useEffect(() => {
    const unsub = db.subscribeShared('bookings', (ev) => {
      if (ev.type !== 'INSERT' || !ev.data) return
      const b = ev.data
      if (myStaffId && barberOf(b) !== myStaffId) return
      setToast({
        title: `Nova marcação — ${b.clientName || 'cliente'}`,
        body: `${b.serviceName} · ${b.date} · ${b.startLabel}–${b.endLabel}`,
      })
      clearTimeout(toastTimer.current)
      toastTimer.current = setTimeout(() => setToast(null), 7000)
    })
    return () => {
      if (typeof unsub === 'function') unsub()
      else unsub?.unsubscribe?.()
      clearTimeout(toastTimer.current)
    }
  }, [myStaffId])

  const showToast = (title, body) => {
    setToast({ title, body })
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 7000)
  }

  const bookingsByDate = useMemo(() => {
    const m = new Map()
    for (const b of visibleBookings) {
      if (b.status === 'cancelled') continue
      if (!m.has(b.date)) m.set(b.date, [])
      m.get(b.date).push(b)
    }
    for (const arr of m.values()) arr.sort((a, b) => a.startMin - b.startMin)
    return m
  }, [visibleBookings])

  const blocksByDate = useMemo(() => {
    const m = new Map()
    for (const h of visibleHolds) {
      if (h.kind !== 'block') continue
      if (!m.has(h.date)) m.set(h.date, [])
      m.get(h.date).push(h)
    }
    for (const arr of m.values()) arr.sort((a, b) => a.startMin - b.startMin)
    return m
  }, [visibleHolds])

  const bookingByHoldId = useMemo(() => {
    const m = new Map()
    for (const b of visibleBookings) if (b.holdId && b.status !== 'cancelled') m.set(b.holdId, b)
    return m
  }, [visibleBookings])

  // Clients who requested a late cancellation, waiting for the barber's decision.
  const cancelRequests = useMemo(() => {
    return visibleBookings
      .filter(b => b.cancelRequested && b.status !== 'cancelled')
      .sort((a, b) => String(a.date + a.startMin).localeCompare(String(b.date + b.startMin)))
  }, [visibleBookings])

  const scopeMatch = b => barberFilter === 'all' || barberOf(b) === barberFilter

  async function blockSlot(barberId, t, endMin) {
    setBusy(true)
    try {
      await db.insertShared('holds', {
        date: dateStr, startMin: t, endMin, kind: 'block', barberId,
        startLabel: minToHHMM(t), endLabel: minToHHMM(endMin),
      }, `hold:${barberId}:${dateStr}:${t}`, { groupId: STAFF_GROUP })
    } catch { /* already claimed or offline */ }
    setBusy(false)
  }

  async function unblock(hold) {
    setBusy(true)
    try { await db.deleteShared('holds', hold.id) } catch { /* ignore */ }
    setBusy(false)
  }

  // Cancel a booking (barber side): mark cancelled + free the slot, KEEPING the
  // row so the client's history and the customer stats still count it.
  async function cancelBooking(b) {
    setBusy(true)
    try {
      await db.updateShared('bookings', b.id, { status: 'cancelled', cancelRequested: false })
      if (b.holdId) await db.deleteShared('holds', b.holdId).catch(() => {})
      setSelected(null)
      setCancelConfirming(false)
    } catch { /* ignore */ }
    setBusy(false)
  }

  // Approve a client's cancellation request — same effect as the barber cancelling.
  async function approveCancelRequest(b) {
    setBusy(true)
    try {
      await db.updateShared('bookings', b.id, { status: 'cancelled', cancelRequested: false })
      if (b.holdId) await db.deleteShared('holds', b.holdId).catch(() => {})
    } catch { /* ignore */ }
    setBusy(false)
  }

  // Reject a cancellation request — keep the booking, clear the request flag.
  async function rejectCancelRequest(b) {
    setBusy(true)
    try { await db.updateShared('bookings', b.id, { cancelRequested: false }) } catch { /* ignore */ }
    setBusy(false)
  }

  function shiftDay(n) {
    const [y, m, d] = dateStr.split('-').map(Number)
    setDateStr(dateToStr(addDays(new Date(y, m - 1, d), n)))
  }

  function shiftMonth(n) {
    const cur = strToDate(dateStr)
    setDateStr(dateToStr(new Date(cur.getFullYear(), cur.getMonth() + n, 1)))
  }

  const today = dateToStr(new Date())
  const week = weekOf(strToDate(dateStr))
  const monthRef = strToDate(dateStr)
  const month = monthGrid(monthRef)
  const weekNavLabel = `${formatDayLabel(dateToStr(week[0]))} – ${formatDayLabel(dateToStr(week[6]))}`

  return (
    <div className="h-full overflow-y-auto px-4 md:px-8 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-10">
      <div className="max-w-6xl mx-auto w-full pt-6 md:pt-10">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 rise-in">
          <div>
            <h1 className="font-display text-4xl text-secondary">Painel do barbeiro</h1>
            <p className="text-secondary/45 text-xs mt-1 flex items-center gap-1.5">
              <BellRing className="w-3.5 h-3.5 text-primary" />
              {isRestricted ? 'A ver apenas as tuas marcações' : 'Alerta na tela + email + push a cada nova marcação'}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setWalkInOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 transition-colors min-h-[40px]"
            >
              <Plus className="w-4 h-4" /> Marcar por cliente
            </button>
            <button
              onClick={() => setLimitOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-white/15 text-secondary/80 text-xs font-semibold hover:bg-white/5 transition-colors min-h-[40px]"
            >
              <CalendarClock className="w-4 h-4 text-primary" /> Datas abertas
            </button>
            <button
              onClick={() => { setClientView(true); navigate('/') }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-white/15 text-secondary/80 text-xs font-semibold hover:bg-white/5 transition-colors min-h-[40px]"
            >
              <Eye className="w-4 h-4 text-primary" /> Ver como cliente
            </button>
            <div className="flex rounded-xl border border-white/10 overflow-hidden">
              <button
                onClick={() => setView('day')}
                className={`px-4 py-2.5 text-xs font-semibold transition-colors min-h-[40px] ${view === 'day' ? 'bg-primary text-black' : 'text-secondary/60 hover:bg-white/5'}`}
              >
                Dia
              </button>
              <button
                onClick={() => setView('week')}
                className={`px-4 py-2.5 text-xs font-semibold transition-colors min-h-[40px] ${view === 'week' ? 'bg-primary text-black' : 'text-secondary/60 hover:bg-white/5'}`}
              >
                Semana
              </button>
              <button
                onClick={() => setView('month')}
                className={`px-4 py-2.5 text-xs font-semibold transition-colors min-h-[40px] ${view === 'month' ? 'bg-primary text-black' : 'text-secondary/60 hover:bg-white/5'}`}
              >
                Mês
              </button>
            </div>
          </div>
        </div>

        {/* Barber filter (day / week / month views) */}
        {!isRestricted && multiBarber && (
          <div className="mt-4 flex items-center gap-2 flex-wrap">
            <span className="text-[11px] uppercase tracking-wider text-secondary/40 font-bold">Profissional:</span>
            <button
              onClick={() => setBarberFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors min-h-[34px] ${barberFilter === 'all' ? 'border-primary bg-primary/15 text-primary' : 'border-white/10 text-secondary/60 hover:bg-white/5'}`}
            >
              Todos
            </button>
            {staff.map(b => (
              <button
                key={b.id}
                onClick={() => setBarberFilter(b.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors min-h-[34px] ${barberFilter === b.id ? 'border-primary bg-primary/15 text-primary' : 'border-white/10 text-secondary/60 hover:bg-white/5'}`}
              >
                {b.name}
              </button>
            ))}
          </div>
        )}

        {/* Pending cancellation requests */}
        {cancelRequests.length > 0 && (
          <div className="mt-6 rise-in rounded-2xl border border-amber-500/40 bg-amber-500/[0.06] p-4">
            <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
              <AlertTriangle className="w-4 h-4" /> Pedidos de cancelamento ({cancelRequests.length})
            </h2>
            <div className="mt-3 space-y-2">
              {cancelRequests.map(b => (
                <div key={b.id} className="rounded-xl bg-black/30 border border-white/10 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-secondary">{b.clientName}</div>
                    <div className="text-xs text-secondary/50">{b.serviceName} · {b.date} · {b.startLabel}–{b.endLabel}{b.barberName ? ` · ${b.barberName}` : ''}</div>
                    {b.cancelReason && <div className="text-xs text-secondary/60 mt-0.5 italic">“{b.cancelReason}”</div>}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      onClick={() => approveCancelRequest(b)}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-50 min-h-[38px]"
                    >
                      <Check className="w-3.5 h-3.5" /> Aprovar
                    </button>
                    <button
                      onClick={() => rejectCancelRequest(b)}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 text-secondary/70 text-xs font-semibold hover:bg-white/5 disabled:opacity-50 min-h-[38px]"
                    >
                      <X className="w-3.5 h-3.5" /> Recusar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex items-center gap-2 text-secondary/40 text-sm mt-8"><Loader2 className="w-4 h-4 animate-spin" /> A carregar calendário…</div>
        ) : view === 'day' ? (
          /* ── DAY VIEW ── */
          <div className="mt-6 rise-in">
            <div className="flex items-center justify-between gap-2">
              <button onClick={() => shiftDay(-1)} className="w-10 h-10 rounded-lg border border-white/10 flex items-center justify-center text-secondary/60 hover:bg-white/5">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-center">
                <div className="font-display text-2xl text-secondary uppercase">{formatDayLong(dateStr)}</div>
                {dateStr !== today && (
                  <button onClick={() => setDateStr(today)} className="text-[11px] text-primary hover:underline">ir para hoje</button>
                )}
              </div>
              <button onClick={() => shiftDay(1)} className="w-10 h-10 rounded-lg border border-white/10 flex items-center justify-center text-secondary/60 hover:bg-white/5">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {isVacationDate(shop.vacations, dateStr) && (
              <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 flex items-center gap-2">
                <CalendarOff className="w-4 h-4" /> Férias neste dia — sem marcações.
              </div>
            )}

            <div className="mt-4 flex items-center gap-4 text-[11px] text-secondary/40">
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-primary/40 border border-primary inline-block" /> Marcações</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-red-500/20 border border-red-500/50 inline-block" /> Bloqueado</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-sky-500/20 border border-sky-400/50 inline-block" /> Pausa</span>
              <span className="hidden sm:inline">Toca num horário livre para bloquear · toca num bloqueio para libertar</span>
            </div>

            {multiBarber && barberFilter === 'all' ? (
              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                {panelStaff.map(b => (
                  <DayColumn
                    key={b.id}
                    barber={b}
                    hours={hours}
                    shop={shop}
                    bookings={visibleBookings}
                    holds={visibleHolds}
                    dateStr={dateStr}
                    today={today}
                    busy={busy}
                    onBlock={blockSlot}
                    onUnblock={unblock}
                    onSelect={setSelected}
                  />
                ))}
              </div>
            ) : (
              <DayColumn
                barber={panelStaff.find(s => s.id === barberFilter) || panelStaff[0]}
                hours={hours}
                shop={shop}
                bookings={visibleBookings}
                holds={visibleHolds}
                dateStr={dateStr}
                today={today}
                busy={busy}
                onBlock={blockSlot}
                onUnblock={unblock}
                onSelect={setSelected}
                hideName={!multiBarber}
              />
            )}
          </div>
        ) : view === 'week' ? (
          /* ── WEEK VIEW ── */
          <div className="mt-6 rise-in">
            <PeriodNav
              label={`Semana ${weekNavLabel}`}
              onPrev={() => shiftDay(-7)}
              onNext={() => shiftDay(7)}
              showToday={!week.some(d => dateToStr(d) === today)}
              onToday={() => setDateStr(today)}
            />
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
              {week.map(d => {
                const ds = dateToStr(d)
                const isToday = ds === today
                const bs = (bookingsByDate.get(ds) || []).filter(scopeMatch)
                const bl = (blocksByDate.get(ds) || []).filter(scopeMatch)
                return (
                  <div key={ds} className={`rounded-2xl border p-3 min-h-[140px] ${isToday ? 'border-primary/50 bg-primary/[0.06]' : 'border-white/10 bg-white/[0.02]'}`}>
                    <button onClick={() => { setDateStr(ds); setView('day') }} className="w-full text-left">
                      <div className="text-[10px] uppercase tracking-wider text-secondary/40">{weekdayShort(d)}</div>
                      <div className={`font-display text-2xl leading-none mt-0.5 ${isToday ? 'text-primary' : 'text-secondary'}`}>{d.getDate()}</div>
                    </button>
                    {hoursForDate(hours, ds).special && (
                      <div className="mt-2 rounded-md bg-primary/15 border border-primary/40 px-2 py-1 text-[10px] font-bold text-primary flex items-center gap-1 truncate">
                        <Star className="w-3 h-3 shrink-0" /> {hoursForDate(hours, ds).closed ? 'Fechado' : `${minToHHMM(hoursForDate(hours, ds).open)}–${minToHHMM(hoursForDate(hours, ds).close)}`}
                      </div>
                    )}
                    {isVacationDate(shop.vacations, ds) && (
                      <div className="mt-2 rounded-md bg-amber-500/15 border border-amber-500/40 px-2 py-1 text-[10px] font-bold text-amber-300 flex items-center gap-1">
                        <CalendarOff className="w-3 h-3" /> Férias
                      </div>
                    )}
                    <div className="mt-2 space-y-1.5">
                      {bs.map(b => (
                        <button key={b.id} onClick={() => { setDateStr(ds); setSelected(b) }} className="w-full text-left rounded-lg bg-primary/15 border border-primary/30 px-2 py-1.5 hover:bg-primary/25 transition-colors">
                          <div className="text-[10px] font-bold text-primary">{b.startLabel}{multiBarber && b.barberName ? ` · ${b.barberName}` : ''}</div>
                          <div className="text-[11px] text-secondary truncate">{b.clientName}</div>
                        </button>
                      ))}
                      {bl.map(h => (
                        <div key={h.id} className="rounded-lg bg-red-500/10 border border-red-500/30 px-2 py-1.5">
                          <div className="text-[10px] font-bold text-red-300/80">{h.startLabel}–{h.endLabel}</div>
                          <div className="text-[10px] text-red-300/50">Bloqueado{multiBarber && h.barberId ? ` · ${staff.find(x => x.id === h.barberId)?.name || ''}` : ''}</div>
                        </div>
                      ))}
                      {bs.length === 0 && bl.length === 0 && (
                        <div className="text-[11px] text-secondary/25">—</div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="mt-4 text-xs text-secondary/40">
              Toca num dia para abrir a vista diária
            </div>
          </div>
        ) : (
          /* ── MONTH VIEW ── */
          <div className="mt-6 rise-in">
            <PeriodNav
              label={monthLabel(monthRef)}
              onPrev={() => shiftMonth(-1)}
              onNext={() => shiftMonth(1)}
              showToday={monthRef.getMonth() !== new Date().getMonth() || monthRef.getFullYear() !== new Date().getFullYear()}
              onToday={() => setDateStr(today)}
            />
            <div className="mt-4 grid grid-cols-7 gap-1 md:gap-2">
              {WEEK_HEAD.map(w => (
                <div key={w} className="text-center text-[10px] uppercase tracking-wider text-secondary/40 pb-1">{w}</div>
              ))}
              {month.flat().map(d => {
                const ds = dateToStr(d)
                const inMonth = d.getMonth() === monthRef.getMonth()
                const isToday = ds === today
                const dh = hoursForDate(hours, ds)
                const vac = isVacationDate(shop.vacations, ds)
                const bs = (bookingsByDate.get(ds) || []).filter(scopeMatch)
                const off = dh.closed || vac
                return (
                  <button
                    key={ds}
                    onClick={() => { setDateStr(ds); setView('day') }}
                    className={`relative rounded-xl border p-1.5 md:p-2 min-h-[64px] md:min-h-[96px] text-left flex flex-col transition-colors hover:border-primary/50 ${
                      isToday ? 'border-primary/60 bg-primary/[0.08]'
                        : off ? 'border-white/5 bg-white/[0.01]'
                        : 'border-white/10 bg-white/[0.03]'
                    } ${inMonth ? '' : 'opacity-35'}`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className={`font-display text-lg md:text-xl leading-none ${isToday ? 'text-primary' : off ? 'text-secondary/35' : 'text-secondary'}`}>{d.getDate()}</span>
                      {dh.special && <Star className="w-3 h-3 text-primary shrink-0" />}
                    </div>
                    {bs.length === 0 && vac ? (
                      <span className="mt-auto text-[9px] md:text-[10px] font-bold text-amber-300 truncate">Férias</span>
                    ) : bs.length === 0 && dh.closed ? (
                      <span className="mt-auto text-[9px] md:text-[10px] text-secondary/30 truncate">Fechado</span>
                    ) : bs.length > 0 ? (
                      <>
                        <div className="hidden md:block mt-1.5 space-y-0.5">
                          {bs.slice(0, 2).map(b => (
                            <div key={b.id} className="text-[10px] text-secondary/80 truncate"><span className="text-primary font-bold">{b.startLabel}</span> {b.clientName}</div>
                          ))}
                          {bs.length > 2 && <div className="text-[10px] text-secondary/40">+{bs.length - 2} mais</div>}
                          {off && <div className="text-[9px] font-bold text-amber-300 truncate">{vac ? 'Férias' : 'Fechado'} · com marcação</div>}
                        </div>
                        <span className="md:hidden mt-auto self-start rounded-full bg-primary text-black text-[10px] font-bold px-1.5 min-w-[18px] text-center">{bs.length}</span>
                      </>
                    ) : null}
                  </button>
                )
              })}
            </div>
            <div className="mt-4 text-xs text-secondary/40">
              {(() => {
                let n = 0
                for (const [ds, arr] of bookingsByDate) {
                  const dd = strToDate(ds)
                  if (dd.getMonth() === monthRef.getMonth() && dd.getFullYear() === monthRef.getFullYear()) n += arr.filter(scopeMatch).length
                }
                return `${n} marcação(ões) neste mês · toca num dia para ver o detalhe`
              })()}
            </div>
          </div>
        )}
      </div>

      {/* Walk-in booking modal */}
      {walkInOpen && (
        <WalkInBooking
          lockedBarberId={isRestricted ? myStaffId : undefined}
          onClose={() => setWalkInOpen(false)}
          onCreated={b => {
            setWalkInOpen(false)
            showToast('Marcação criada', `${b.clientName} · ${b.serviceName} · ${b.date} ${b.startLabel}`)
          }}
        />
      )}

      {/* Booking detail sheet */}
      {selected && (
        <div
          className="app-modal fixed inset-0 z-40 bg-black/60 flex items-end md:items-center justify-center"
          style={{ height: 'var(--visual-height, 100dvh)' }}
          onClick={() => setSelected(null)}
        >
          <div
            className="w-full md:max-w-md bg-[rgb(26_22_19)] border border-white/10 rounded-t-3xl md:rounded-3xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] md:pb-6 overflow-y-auto"
            style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 2rem)' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="font-display text-3xl text-secondary">{selected.clientName}</h2>
                <p className="text-xs text-primary mt-1 flex items-center gap-1.5"><Scissors className="w-3.5 h-3.5" /> {selected.serviceName}</p>
              </div>
              <button onClick={() => setSelected(null)} className="w-9 h-9 rounded-lg border border-white/10 flex items-center justify-center text-secondary/50 hover:bg-white/5">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-4 rounded-2xl bg-black/30 border border-white/10 p-4 space-y-2 text-sm">
              {selected.barberName && <DRow icon={UserRound} label="Profissional" value={selected.barberName} />}
              <DRow icon={CalendarDays} label="Data" value={formatDayLong(selected.date)} />
              <DRow icon={Clock} label="Hora" value={`${selected.startLabel} – ${selected.endLabel} (${durationLabel(selected.durationMin)})`} />
              <DRow icon={Phone} label="Telefone" value={selected.clientPhone || '—'} />
              <div className="flex justify-between gap-4">
                <span className="text-secondary/45">Email</span>
                <span className="text-secondary font-medium text-right break-all">{selected.clientEmail || '—'}</span>
              </div>
              {selected.birthDate && (
                <div className="flex justify-between gap-4">
                  <span className="text-secondary/45">Nascimento</span>
                  <span className="text-secondary font-medium">{selected.birthDate}</span>
                </div>
              )}
              {selected.customNote && (
                <div className="flex justify-between gap-4">
                  <span className="text-secondary/45">Pedido</span>
                  <span className="text-secondary font-medium text-right">{selected.customNote}</span>
                </div>
              )}
              <div className="flex justify-between gap-4 pt-1 border-t border-white/10">
                <span className="text-secondary/45">Preço</span>
                <span className="text-primary font-display text-xl leading-none">{selected.priceLabel || euros(selected.price)}</span>
              </div>
            </div>
            {/* Move to another time (same day) — two-step confirmation */}
            <div className="mt-4 rounded-2xl border border-primary/30 bg-primary/[0.05] p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                <ArrowLeftRight className="w-3.5 h-3.5" /> Mudar a hora
              </div>
              {moveOptions.length === 0 ? (
                <p className="mt-2 text-xs text-secondary/45">Não há outros horários livres neste dia para esta duração.</p>
              ) : (
                <>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      onClick={() => nudge(-1)}
                      disabled={busy || !moveOptions.some(t => t < (moveTo ?? selected.startMin))}
                      className="flex-1 px-3 py-2.5 rounded-lg border border-white/15 text-secondary/80 text-xs font-semibold hover:bg-white/5 disabled:opacity-30 min-h-[44px] flex items-center justify-center gap-1"
                    >
                      <ChevronLeft className="w-4 h-4" /> Mais cedo
                    </button>
                    <div className="w-20 text-center">
                      <div className="text-[10px] text-secondary/40">{moveTo === null ? 'atual' : 'nova hora'}</div>
                      <div className={`font-display text-2xl leading-none ${moveTo === null ? 'text-secondary/60' : 'text-primary'}`}>{minToHHMM(moveTo ?? selected.startMin)}</div>
                    </div>
                    <button
                      onClick={() => nudge(1)}
                      disabled={busy || !moveOptions.some(t => t > (moveTo ?? selected.startMin))}
                      className="flex-1 px-3 py-2.5 rounded-lg border border-white/15 text-secondary/80 text-xs font-semibold hover:bg-white/5 disabled:opacity-30 min-h-[44px] flex items-center justify-center gap-1"
                    >
                      Mais tarde <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="mt-3 grid grid-cols-5 gap-1.5 max-h-32 overflow-y-auto">
                    {moveOptions.map(t => (
                      <button
                        key={t}
                        onClick={() => { setMoveTo(t); setMoveConfirming(false); setMoveError('') }}
                        className={`rounded-md py-1.5 text-[11px] font-semibold transition-colors ${moveTo === t ? 'bg-primary text-black' : 'border border-primary/30 text-primary hover:bg-primary/15'}`}
                      >
                        {minToHHMM(t)}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {moveError && <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">{moveError}</div>}
              {moveTo !== null && !moveConfirming && (
                <button
                  onClick={() => setMoveConfirming(true)}
                  disabled={busy}
                  className="mt-3 w-full px-4 py-2.5 rounded-lg bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-50 min-h-[44px]"
                >
                  Mover para as {minToHHMM(moveTo)}
                </button>
              )}
              {moveTo !== null && moveConfirming && (
                <div className="mt-3 rounded-xl border border-primary/50 bg-black/30 p-3">
                  <p className="text-xs text-secondary font-semibold">
                    Tens a certeza? A marcação de {selected.clientName} passa de {selected.startLabel} para {minToHHMM(moveTo)}–{minToHHMM(moveTo + (selected.endMin - selected.startMin))}. Confirma que combinaste com o cliente.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      onClick={() => moveBooking(selected, moveTo)}
                      disabled={busy}
                      className="flex-1 px-4 py-2.5 rounded-lg bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-50 min-h-[42px] flex items-center justify-center gap-1.5"
                    >
                      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Sim, mover
                    </button>
                    <button
                      onClick={() => setMoveConfirming(false)}
                      disabled={busy}
                      className="flex-1 px-4 py-2.5 rounded-lg border border-white/15 text-secondary/70 text-xs font-semibold hover:bg-white/5 disabled:opacity-50 min-h-[42px]"
                    >
                      Não
                    </button>
                  </div>
                </div>
              )}
            </div>

            {!cancelConfirming ? (
              <button
                onClick={() => setCancelConfirming(true)}
                className="mt-4 w-full px-5 py-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 font-semibold text-sm hover:bg-red-500/25 transition-colors min-h-[48px] flex items-center justify-center gap-2"
              >
                <Ban className="w-4 h-4" />
                Cancelar marcação e libertar horário
              </button>
            ) : (
              <div className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3">
                <p className="text-xs text-red-200 font-semibold">Tens a certeza que queres cancelar esta marcação? O horário volta a ficar disponível.</p>
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => cancelBooking(selected)}
                    disabled={busy}
                    className="flex-1 px-4 py-2.5 rounded-lg bg-red-500/25 border border-red-500/50 text-red-200 text-xs font-bold hover:bg-red-500/35 disabled:opacity-50 min-h-[42px] flex items-center justify-center gap-1.5"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Sim, cancelar
                  </button>
                  <button
                    onClick={() => setCancelConfirming(false)}
                    disabled={busy}
                    className="flex-1 px-4 py-2.5 rounded-lg border border-white/15 text-secondary/70 text-xs font-semibold hover:bg-white/5 disabled:opacity-50 min-h-[42px]"
                  >
                    Não
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Booking horizon — last date clients may book, per professional */}
      {limitOpen && (
        <BookingLimitSheet
          shop={shop}
          members={panelStaff}
          onClose={() => setLimitOpen(false)}
          onSaved={msg => showToast('Datas abertas', msg)}
        />
      )}

      {/* Real-time toast */}
      {toast && (
        <div className="fixed top-[calc(env(safe-area-inset-top,0px)+1rem)] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-sm rise-in">
          <div className="rounded-2xl border border-primary/50 bg-[rgb(30_25_18/0.98)] shadow-xl px-4 py-3 flex items-start gap-3">
            <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5 text-primary" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-secondary">{toast.title}</div>
              <div className="text-xs text-secondary/55 truncate">{toast.body}</div>
            </div>
            <button onClick={() => setToast(null)} className="text-secondary/40 hover:text-secondary shrink-0">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// One barber's day column — its own hours, breaks, bookings and blocks.
function DayColumn({ barber, hours, shop, bookings, holds, dateStr, today, busy, onBlock, onUnblock, onSelect, hideName }) {
  const barberId = barber?.id || 'default'
  const bh = useMemo(() => barberHours(hours, barber), [hours, barber])
  const dayHours = hoursForDate(bh, dateStr)
  const slots = dayHours.closed ? [] : buildSlots({ open: dayHours.open, close: dayHours.close, stepMin: hours.stepMin })
  const dayBookings = (bookings || []).filter(b => b.status !== 'cancelled' && b.date === dateStr && barberOf(b) === barberId)
  const dayBlocks = (holds || []).filter(h => h.kind === 'block' && h.date === dateStr && barberOf(h) === barberId)
  const dayBreaks = activeBreaks(dayHours)

  // Confirmed bookings the time grid can't show (day now closed, time outside the
  // current hours, or starting inside another booking/block). Listed separately so
  // a booking never disappears from the panel after the schedule changes.
  const offSchedule = dayBookings
    .filter(b => dayHours.closed
      || !slots.includes(b.startMin)
      || dayBookings.some(o => o.id !== b.id && b.startMin > o.startMin && b.startMin < o.endMin)
      || dayBlocks.some(h => b.startMin > h.startMin && b.startMin < h.endMin))
    .sort((a, b) => a.startMin - b.startMin)

  function handleBlock(t) {
    // Block until the default length, or until the next occupied start / closing.
    let end = Math.min(t + hours.blockMin, dayHours.close)
    for (const b of dayBookings) if (b.startMin > t && b.startMin < end) end = b.startMin
    for (const h of dayBlocks) if (h.startMin > t && h.startMin < end) end = h.startMin
    for (const br of dayBreaks) if (br.start > t && br.start < end) end = br.start
    if (end <= t) end = Math.min(t + hours.stepMin, dayHours.close)
    onBlock(barberId, t, end)
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.01] overflow-hidden">
      {!hideName && (
        <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            <UserRound className="w-3.5 h-3.5 text-primary" />
          </div>
          <span className="font-semibold text-sm text-secondary">{barber?.name || 'Barbeiro'}</span>
        </div>
      )}

      {dayHours.special && (
        <div className="mx-4 mt-3 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs text-primary flex items-center gap-2">
          <Star className="w-3.5 h-3.5 shrink-0" /> {dayHours.label}: {dayHours.closed ? 'fechado' : `${minToHHMM(dayHours.open)}–${minToHHMM(dayHours.close)}`}
        </div>
      )}

      {offSchedule.length > 0 && (
        <div className="mx-4 mt-3 rounded-xl border border-amber-500/40 bg-amber-500/[0.07] p-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" /> Fora do horário ({offSchedule.length})
          </div>
          <p className="text-[11px] text-amber-200/60 mt-0.5">Marcações confirmadas que já não batem com o horário deste dia. Toca para ver, mover ou cancelar.</p>
          <div className="mt-2 space-y-1.5">
            {offSchedule.map(b => (
              <button
                key={b.id}
                onClick={() => onSelect(b)}
                className="w-full text-left rounded-lg bg-black/30 border border-amber-500/30 px-3 py-2 hover:bg-amber-500/10 transition-colors flex items-center justify-between gap-2 min-h-[44px]"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-secondary truncate">{b.clientName}</div>
                  <div className="text-[11px] text-secondary/50 truncate">{b.serviceName} · {b.startLabel}–{b.endLabel}</div>
                </div>
                <span className="text-amber-300 font-display text-lg leading-none shrink-0">{b.startLabel}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {dayHours.closed ? (
        <div className="m-4 rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-5 text-center text-xs text-secondary/40">
          {dayHours.special ? 'Fechado (horário especial).' : 'Fechado neste dia.'}
        </div>
      ) : (
        <div className="m-4 rounded-xl border border-white/10 divide-y divide-white/5 overflow-hidden">
          {slots.map(t => {
            const showHourLabel = t % 60 === 0
            const booking = dayBookings.find(b => b.startMin === t)
            const block = dayBlocks.find(h => h.startMin === t)
            const insideBooking = dayBookings.find(b => t > b.startMin && t < b.endMin)
            const insideBlock = dayBlocks.find(h => t > h.startMin && t < h.endMin)
            const brk = dayBreaks.find(b => t >= b.start && t < b.end)

            if (brk && !booking && !insideBooking) {
              const BIcon = brk.key === 'lunch' ? Coffee : UtensilsCrossed
              if (t - hours.stepMin >= brk.start && t !== slots[0]) {
                return (
                  <div key={t} className="flex items-stretch min-h-[28px]">
                    <div className="w-16 shrink-0 border-r border-white/5" />
                    <div className="flex-1 bg-sky-500/[0.06] border-l-2 border-sky-400/40" />
                  </div>
                )
              }
              return (
                <div key={t} className="flex items-stretch min-h-[44px]">
                  <div className={`w-16 shrink-0 border-r border-white/5 px-2 py-2 text-right text-xs font-semibold ${showHourLabel ? 'text-primary' : 'text-secondary/30'}`}>
                    {minToHHMM(t)}
                  </div>
                  <div className="flex-1 bg-sky-500/10 border-l-2 border-sky-400/50 px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-sky-200 flex items-center gap-1.5">
                      <BIcon className="w-3.5 h-3.5" /> {brk.label} {minToHHMM(brk.start)}–{minToHHMM(brk.end)}
                    </span>
                    <span className="text-[10px] text-sky-200/50">muda em Config</span>
                  </div>
                </div>
              )
            }

            if (insideBooking || insideBlock) {
              return (
                <div key={t} className="flex items-stretch min-h-[36px]">
                  <div className="w-16 shrink-0 border-r border-white/5" />
                  <div className={`flex-1 ${insideBooking ? 'bg-primary/10 border-l-2 border-primary' : 'bg-red-500/5 border-l-2 border-red-500/40'}`} />
                </div>
              )
            }
            if (booking) {
              return (
                <div key={t} className="flex items-stretch min-h-[56px]">
                  <div className={`w-16 shrink-0 border-r border-white/5 px-2 py-2 text-right text-xs font-semibold ${showHourLabel ? 'text-primary' : 'text-secondary/30'}`}>
                    {minToHHMM(t)}
                  </div>
                  <button onClick={() => onSelect(booking)} className="flex-1 bg-primary/10 border-l-2 border-primary px-3 py-2 text-left hover:bg-primary/20 transition-colors">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-secondary truncate">{booking.clientName}</div>
                        <div className="text-[11px] text-secondary/50 truncate">
                          {booking.serviceName} · {booking.startLabel}–{booking.endLabel} · {durationLabel(booking.durationMin)}
                        </div>
                      </div>
                      <div className="text-primary font-display text-lg leading-none shrink-0">{booking.priceLabel || euros(booking.price)}</div>
                    </div>
                  </button>
                </div>
              )
            }
            if (block) {
              return (
                <div key={t} className="flex items-stretch min-h-[48px]">
                  <div className={`w-16 shrink-0 border-r border-white/5 px-2 py-2 text-right text-xs font-semibold ${showHourLabel ? 'text-primary' : 'text-secondary/30'}`}>
                    {minToHHMM(t)}
                  </div>
                  <button
                    onClick={() => onUnblock(block)}
                    disabled={busy}
                    className="flex-1 bg-red-500/10 border-l-2 border-red-500/50 barber-stripes px-3 py-2 text-left hover:bg-red-500/20 transition-colors flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-semibold text-red-300 flex items-center gap-1.5">
                      <Ban className="w-3.5 h-3.5" /> Bloqueado {block.startLabel}–{block.endLabel}
                    </span>
                    <span className="text-[10px] text-red-300/60 flex items-center gap-1"><Unlock className="w-3 h-3" /> tocar para libertar</span>
                  </button>
                </div>
              )
            }
            return (
              <div key={t} className="flex items-stretch min-h-[44px] group">
                <div className={`w-16 shrink-0 border-r border-white/5 px-2 py-2 text-right text-xs font-semibold ${showHourLabel ? 'text-primary' : 'text-secondary/25'}`}>
                  {minToHHMM(t)}
                </div>
                <button
                  onClick={() => handleBlock(t)}
                  disabled={busy}
                  className="flex-1 px-3 py-2 text-left hover:bg-white/[0.04] transition-colors flex items-center gap-1.5 text-secondary/25 hover:text-secondary/60"
                >
                  <Lock className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                  <span className="text-[11px] opacity-0 group-hover:opacity-100 transition-opacity">Livre — tocar para bloquear {hours.blockMin} min</span>
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Is this hold the time lock of the given booking itself?
function isOwnHold(h, b) {
  if (b.holdId) return h.id === b.holdId
  return h.kind === 'booking' && h.startMin === b.startMin && h.endMin === b.endMin
}

function BookingLimitSheet({ shop, members, onClose, onSaved }) {
  const [drafts, setDrafts] = useState(() => Object.fromEntries(members.map(m => [m.id, bookingLimitFor(shop, m)])))
  const [savingId, setSavingId] = useState(null)
  const [err, setErr] = useState('')
  const today = dateToStr(new Date())

  async function save(m, value) {
    setSavingId(m.id)
    setErr('')
    try {
      await saveBookingLimit(shop, m.id, value)
      setDrafts(d => ({ ...d, [m.id]: value }))
      onSaved(value ? `${m.name}: marcações até ${formatDayLong(value)}` : `${m.name}: sem limite de datas`)
    } catch {
      setErr('Não foi possível guardar. Tenta novamente.')
    }
    setSavingId(null)
  }

  return (
    <div
      className="app-modal fixed inset-0 z-40 bg-black/60 flex items-end md:items-center justify-center"
      style={{ height: 'var(--visual-height, 100dvh)' }}
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-md bg-[rgb(26_22_19)] border border-white/10 rounded-t-3xl md:rounded-3xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] md:pb-6 overflow-y-auto"
        style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 2rem)' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-3xl text-secondary">Datas abertas</h2>
            <p className="text-xs text-secondary/50 mt-1">Até que dia os clientes podem marcar. Os dias depois disso não aparecem. Tu continuas a poder marcar pelo painel.</p>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-lg border border-white/10 flex items-center justify-center text-secondary/50 hover:bg-white/5 shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="mt-4 space-y-3">
          {members.map(m => {
            const saved = bookingLimitFor(shop, m)
            const val = drafts[m.id] || ''
            return (
              <div key={m.id} className="rounded-2xl border border-white/10 bg-black/30 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-secondary flex items-center gap-1.5"><UserRound className="w-4 h-4 text-primary" /> {m.name}</span>
                  <span className="text-[11px] text-secondary/50">{saved ? `até ${formatDayLabel(saved)}` : 'sem limite'}</span>
                </div>
                <input
                  type="date"
                  min={today}
                  value={val}
                  onChange={e => setDrafts(d => ({ ...d, [m.id]: e.target.value }))}
                  className="mt-3 w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary/60"
                />
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => save(m, val)}
                    disabled={!val || val === saved || savingId === m.id}
                    className="flex-1 px-4 py-2.5 rounded-lg bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-40 min-h-[42px] flex items-center justify-center gap-1.5"
                  >
                    {savingId === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Guardar
                  </button>
                  <button
                    onClick={() => save(m, '')}
                    disabled={!saved || savingId === m.id}
                    className="flex-1 px-4 py-2.5 rounded-lg border border-white/15 text-secondary/70 text-xs font-semibold hover:bg-white/5 disabled:opacity-40 min-h-[42px]"
                  >
                    Tirar limite
                  </button>
                </div>
              </div>
            )
          })}
        </div>
        {err && <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">{err}</div>}
      </div>
    </div>
  )
}

function PeriodNav({ label, onPrev, onNext, showToday, onToday }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <button onClick={onPrev} aria-label="Anterior" className="w-10 h-10 rounded-lg border border-white/10 flex items-center justify-center text-secondary/60 hover:bg-white/5">
        <ChevronLeft className="w-4 h-4" />
      </button>
      <div className="text-center">
        <div className="font-display text-2xl text-secondary uppercase">{label}</div>
        {showToday && (
          <button onClick={onToday} className="text-[11px] text-primary hover:underline">ir para hoje</button>
        )}
      </div>
      <button onClick={onNext} aria-label="Seguinte" className="w-10 h-10 rounded-lg border border-white/10 flex items-center justify-center text-secondary/60 hover:bg-white/5">
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  )
}

function DRow({ icon: Icon, label, value }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-secondary/45 flex items-center gap-1.5"><Icon className="w-3.5 h-3.5" /> {label}</span>
      <span className="text-secondary font-medium text-right">{value}</span>
    </div>
  )
}
