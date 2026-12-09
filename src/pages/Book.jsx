import { useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { auth } from '../lib/auth'
import { db } from '../lib/db'
import { email } from '../lib/email'
import {
  ArrowLeft, CalendarDays, CalendarPlus, Check, CheckCircle2, ChevronRight, Clock, Info, Loader2, Scissors, Smartphone, UserRound,
} from 'lucide-react'
import { useServices, useHolds, useShopHours, loadProfile, saveProfile, syncClientRoster, loadMyClientRow, STAFF_GROUP, getStaff, barberHours, bookingLimitFor } from '../hooks/useShopData'
import {
  activeBreaks, addDays, buildSlots, dateToStr, dayHoursFor, hoursForDate, durationLabel, euros, formatDayLabel,
  formatDayLong, gapSafeSlots, holdsForDate, isVacationDate, minToHHMM, nowMin, overlaps, weekdayShort,
} from '../utils/time'
import { buildICS, downloadICS, googleCalendarUrl } from '../utils/calendar'
import { SHOP_NAME } from '../components/ShopLogo'

const DRAFT_KEY = 'cutcal-booking-draft'

// Booking wizard: each step is its own page (URL), with a progress strip and a
// back button on every step. When the barber has several staff members, a
// "professional" step is inserted between the service and the date.
const BASE_STEPS = [
  { key: 'servico', path: '/marcar', label: 'Serviço', icon: Scissors },
  { key: 'data', path: '/marcar/data', label: 'Data', icon: CalendarDays },
  { key: 'hora', path: '/marcar/hora', label: 'Hora', icon: Clock },
  { key: 'confirmar', path: '/marcar/confirmar', label: 'Confirmar', icon: CheckCircle2 },
]
const PROF_STEP = { key: 'profissional', path: '/marcar/profissional', label: 'Profissional', icon: UserRound }

function strToDow(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

// Does this professional perform the given service? A barber with no service
// list (or a custom/consultation service) is available for everything.
function barberOffersService(b, service) {
  if (!service || service.kind === 'custom') return true
  const ids = b?.serviceIds
  if (!Array.isArray(ids) || ids.length === 0) return true
  return ids.includes(service.id)
}

function readDraft() {
  try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null') || {} } catch { return {} }
}

export default function Book() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { services, loading: loadingServices } = useServices()
  const { holds } = useHolds()
  const { hours, shop } = useShopHours()

  const initial = useMemo(readDraft, [])
  const [serviceId, setServiceId] = useState(initial.serviceId || null)
  const [customNote, setCustomNote] = useState(initial.customNote || '')
  const [barberId, setBarberId] = useState(initial.barberId || null)
  const [dateStr, setDateStr] = useState(initial.dateStr || null)
  const [startMin, setStartMin] = useState(typeof initial.startMin === 'number' ? initial.startMin : null)
  const [phase, setPhase] = useState(null) // 'auth' | 'profile' | null
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)
  const [form, setForm] = useState({ name: '', phone: '', birthDate: '' })

  const service = services.find(s => s.id === serviceId) || null
  const duration = service?.durationMin || 30

  // Active staff roster (empty → one implicit default barber).
  const staff = useMemo(() => getStaff(shop), [shop])
  const hasMultiple = staff.length > 1
  // Professionals who actually perform the selected service.
  const availableStaff = useMemo(() => staff.filter(b => barberOffersService(b, service)), [staff, service])
  // Effective barber: the picked one, or the single available one.
  const barber = staff.find(b => b.id === barberId) || (staff.length === 1 ? staff[0] : null)
  const effBarberId = barber ? barber.id : 'default'
  const barberHoursObj = useMemo(() => (barber ? barberHours(hours, barber) : hours), [barber, hours])
  // Last date the barber opened for bookings ('' = no limit).
  const bookingLimit = bookingLimitFor(shop, barber)

  const steps = useMemo(() => {
    const base = [...BASE_STEPS]
    if (hasMultiple) base.splice(1, 0, PROF_STEP)
    return base
  }, [hasMultiple])

  const stepIndex = Math.max(0, steps.findIndex(s => s.path === pathname.replace(/\/$/, '')))
  const step = steps[stepIndex]
  const idxOf = k => steps.findIndex(s => s.key === k)

  // Persist the draft (survives reloads and the Google/Apple sign-in return).
  useEffect(() => {
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ serviceId, customNote, barberId, dateStr, startMin })) } catch { /* ignore */ }
  }, [serviceId, customNote, barberId, dateStr, startMin])

  useEffect(() => { setError('') }, [pathname])

  useEffect(() => {
    if (auth.isAuthenticated()) loadProfile().then(p => {
      if (p) setForm({ name: p.name || '', phone: p.phone || '', birthDate: p.birthDate || '' })
    })
  }, [])

  // Next 365 bookable days (skipping weekdays the barber marked closed), using
  // the chosen barber's own schedule when they have one.
  const days = useMemo(() => {
    const out = []
    const today = new Date()
    for (let i = 0; i < 400 && out.length < 365; i++) {
      const d = addDays(today, i)
      const ds = dateToStr(d)
      if (bookingLimit && ds > bookingLimit) break
      if (!dayHoursFor(barberHoursObj, d.getDay()).closed || hoursForDate(barberHoursObj, ds).special) out.push(d)
    }
    return out
  }, [barberHoursObj, bookingLimit])

  // Days grouped by month, so the client can pick the month first.
  const monthGroups = useMemo(() => {
    const groups = []
    for (const d of days) {
      const key = `${d.getFullYear()}-${d.getMonth()}`
      let g = groups[groups.length - 1]
      if (!g || g.key !== key) { g = { key, month: d.getMonth(), year: d.getFullYear(), items: [] }; groups.push(g) }
      g.items.push(d)
    }
    return groups
  }, [days])
  const [monthKey, setMonthKey] = useState(null)
  const activeMonth = useMemo(() => {
    if (!monthGroups.length) return null
    const wanted = monthKey || (dateStr ? `${Number(dateStr.slice(0, 4))}-${Number(dateStr.slice(5, 7)) - 1}` : null)
    return monthGroups.find(g => g.key === wanted) || monthGroups[0]
  }, [monthGroups, monthKey, dateStr])

  const dayHours = useMemo(() => (dateStr ? hoursForDate(barberHoursObj, dateStr) : null), [barberHoursObj, dateStr])
  const vacationDay = useMemo(() => (dateStr ? isVacationDate(shop.vacations, dateStr) : false), [shop.vacations, dateStr])

  const slots = useMemo(() => {
    if (!service || !dateStr || !dayHours || dayHours.closed || vacationDay) return []
    const dayHolds = holdsForDate(holds, dateStr, effBarberId)
    const isToday = dateStr === dateToStr(new Date())
    const now = nowMin()
    const breaks = activeBreaks(dayHours)
    const raw = buildSlots({ open: dayHours.open, close: dayHours.close, stepMin: hours.stepMin }).map(t => {
      const end = t + duration
      let free = true
      if (end > dayHours.close) free = false
      else if (isToday && t <= now) free = false
      else if (dayHolds.some(h => overlaps(t, end, h.startMin, h.endMin))) free = false
      else if (breaks.some(b => overlaps(t, end, b.start, b.end))) free = false
      return { t, free }
    })
    // Hide times that would leave gaps too short for another client.
    // Reference length = the duration of the service being booked (using the
    // shortest service made every slot "safe" on a 15-min grid → no filtering).
    const unit = duration
    const busy = [
      ...dayHolds.map(h => [h.startMin, h.endMin]),
      ...breaks.map(b => [b.start, b.end]),
      ...(isToday ? [[dayHours.open, now + 1]] : []),
    ]
    return gapSafeSlots(raw, { open: dayHours.open, close: dayHours.close, busy, duration, unit })
  }, [service, services, barber, duration, holds, dateStr, hours, dayHours, vacationDay, effBarberId])

  // A slot we had picked became taken in real time → drop it.
  useEffect(() => {
    if (startMin === null || !slots.length) return
    const s = slots.find(x => x.t === startMin)
    if (s && !s.free && !submitting) setStartMin(null)
  }, [slots])

  function goBack() {
    if (stepIndex === 0) navigate('/')
    else navigate(steps[stepIndex - 1].path)
  }

  function pickService(s) {
    setServiceId(s.id)
    setStartMin(null)
    setBarberId(null) // the service may change which professionals are available
    if (s.kind !== 'custom') navigate(hasMultiple ? '/marcar/profissional' : '/marcar/data')
  }

  function pickBarber(id) {
    setBarberId(id)
    setDateStr(null)
    setStartMin(null)
    navigate('/marcar/data')
  }

  function pickDay(ds) {
    setDateStr(ds)
    setStartMin(null)
    navigate('/marcar/hora')
  }

  function pickTime(t) {
    setStartMin(t)
    navigate('/marcar/confirmar')
  }

  function resetDraft() {
    setServiceId(null); setStartMin(null); setCustomNote(''); setDateStr(null); setBarberId(null)
    try { sessionStorage.removeItem(DRAFT_KEY) } catch { /* ignore */ }
  }

  async function onConfirm() {
    setError('')
    if (!service || startMin === null || !dateStr) return
    if (bookingLimit && dateStr > bookingLimit) {
      setError(`As marcações só estão abertas até ${formatDayLong(bookingLimit)}. Escolhe outro dia.`)
      return
    }
    if (service.kind === 'custom' && !customNote.trim()) {
      setError('Descreve o que pretendes no campo "Outro serviço".')
      return
    }
    if (!auth.isAuthenticated()) { setPhase('auth'); return }
    const p = await loadProfile()
    if (!p || !p.name || !p.phone) {
      if (p) setForm({ name: p.name || '', phone: p.phone || '', birthDate: p.birthDate || '' })
      const u = auth.getCurrentUser()
      if (u?.displayName && !form.name) setForm(f => ({ ...f, name: u.displayName }))
      setPhase('profile')
      return
    }
    await submitBooking(p)
  }

  async function onProfileSave() {
    setError('')
    if (!form.name.trim() || !form.phone.trim()) {
      setError('Preenche o nome completo e o contacto telefónico.')
      return
    }
    setSubmitting(true)
    try {
      await saveProfile(form)
      setPhase(null)
      await submitBooking({ ...form })
    } catch {
      setError('Não foi possível guardar os teus dados. Tenta novamente.')
      setSubmitting(false)
    }
  }

  async function submitBooking(p) {
    setSubmitting(true)
    setError('')
    try {
      // Fresh overlap re-check right before writing (double-booking guard),
      // scoped to the chosen barber so two professionals can work in parallel.
      // A hold with no barberId (legacy) blocks everyone — see holdsForDate.
      const dayHolds = (await db.selectShared('holds', { date: dateStr }, { limit:200 }))
        .filter(h => !h.barberId || h.barberId === effBarberId)
      const endMin = startMin + duration
      if (dayHolds.some(h => overlaps(startMin, endMin, h.startMin, h.endMin))) {
        setError('Este horário acabou de ser ocupado. Escolhe outro bloco.')
        setStartMin(null)
        setSubmitting(false)
        navigate('/marcar/hora')
        return
      }
      const user = auth.getCurrentUser()

      const myRow = await loadMyClientRow()
      if (myRow?.blocked) {
        setError('A tua conta está bloqueada — contacta a barbearia para marcares.')
        setSubmitting(false)
        return
      }

      await syncClientRoster(p)

      const holdId = `hold:${effBarberId}:${dateStr}:${startMin}`
      const holdData = {
        date: dateStr, startMin, endMin, kind: 'booking',
        barberId: effBarberId,
        serviceName: service.name,
        startLabel: minToHHMM(startMin), endLabel: minToHHMM(endMin),
      }
      // Bound to the staff group so any barber can free the slot when cancelling.
      try {
        await db.insertShared('holds', holdData, holdId, { groupId: STAFF_GROUP })
      } catch (e) {
        if (/taken|exist|duplicate|conflict/i.test(String(e?.message || ''))) throw e
        await db.insertShared('holds', holdData, holdId)
      }

      let booking
      try {
        booking = await db.insertShared('bookings', {
          serviceId: service.id,
          serviceName: service.kind === 'custom' ? `Outro: ${customNote.trim()}` : service.name,
          customNote: service.kind === 'custom' ? customNote.trim() : '',
          price: service.price ?? null,
          priceLabel: euros(service.price),
          date: dateStr,
          startMin, endMin,
          startLabel: minToHHMM(startMin),
          endLabel: minToHHMM(endMin),
          durationMin: duration,
          clientName: p.name,
          clientEmail: user?.email || '',
          clientUserId: user?.id || '',
          clientPhone: p.phone,
          birthDate: p.birthDate || '',
          barberId: effBarberId,
          barberName: barber?.name || '',
          status: 'confirmed',
          holdId,
        }, undefined, { groupId: STAFF_GROUP, visibleTo: 'creator-and-admin' })
      } catch (e) {
        await db.deleteShared('holds', holdId).catch(() => {})
        throw e
      }

      if (user?.email) {
        const mbwayLine = shop.mbway ? `\n\nPagamento: MbWay para ${shop.mbway} (${booking.priceLabel}).` : ''
        await email.send({
          to: user.email,
          subject: `💈 Marcação confirmada — ${SHOP_NAME}`,
          body: `Olá ${p.name},\n\nA tua marcação está confirmada:\n\nServiço: ${booking.serviceName}\nData: ${formatDayLong(booking.date)}\nHora: ${booking.startLabel} – ${booking.endLabel}\nPreço: ${booking.priceLabel}${mbwayLine}\n\nPodes ver e cancelar em "As minhas marcações" (cancelamento grátis até 2 dias antes).\n\nObrigado pela preferência!\n${SHOP_NAME}`,
          idempotencyKey: `booking-${booking.id}`,
        }).catch(() => {})
      }

      // Notify the professional who will do this service, if they have an email.
      if (barber?.email) {
        await email.send({
          to: barber.email,
          subject: `💈 Nova marcação — ${p.name}`,
          body: `Nova marcação na Barbearia Sevilha!\n\nCliente: ${p.name}\nServiço: ${booking.serviceName}\nData: ${formatDayLong(booking.date)}\nHora: ${booking.startLabel} – ${booking.endLabel}\nPreço: ${booking.priceLabel}\nTelefone: ${p.phone || ''}`,
          idempotencyKey: `barber-${booking.id}-${effBarberId}`,
        }).catch(() => {})
      }

      resetDraft()
      setDone({ ...booking })
    } catch {
      setError('Não foi possível confirmar a marcação. O horário pode ter sido ocupado entretanto.')
      setStartMin(null)
    }
    setSubmitting(false)
  }

  async function onSignIn() {
    const user = await auth.signIn()
    setPhase(null)
    if (!user) return
    const p = await loadProfile()
    if (p) setForm({ name: p.name || '', phone: p.phone || '', birthDate: p.birthDate || '' })
    if (!p || !p.name || !p.phone) setPhase('profile')
    else await submitBooking(p)
  }

  // ── Success screen ──
  if (done) {
    return (
      <div className="h-full overflow-y-auto px-4 md:px-8 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-10">
        <div className="max-w-2xl mx-auto pt-8 rise-in">
          <div className="rounded-3xl border border-primary/40 bg-primary/10 barber-stripes p-6 md:p-8 text-center">
            <div className="w-16 h-16 mx-auto rounded-full bg-primary flex items-center justify-center mb-4">
              <Check className="w-8 h-8 text-black" />
            </div>
            <h1 className="font-display text-4xl text-secondary">Marcação confirmada</h1>
            <p className="text-secondary/60 mt-2 text-sm">O barbeiro foi notificado na hora.</p>
            <div className="mt-6 rounded-2xl bg-black/30 border border-white/10 p-5 text-left space-y-2 text-sm">
              <Row label="Serviço" value={done.serviceName} />
              {hasMultiple && done.barberName && <Row label="Profissional" value={done.barberName} />}
              <Row label="Data" value={formatDayLong(done.date)} />
              <Row label="Hora" value={`${done.startLabel} – ${done.endLabel}`} />
              <Row label="Preço" value={done.priceLabel} />
            </div>

            <div className="mt-4 rounded-2xl border border-primary/30 bg-primary/5 p-4 text-left text-xs text-secondary/70 space-y-2.5">
              {shop.mbway && (
                <div className="flex items-start gap-2">
                  <Smartphone className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span>Pagamento via MbWay para <span className="text-secondary font-semibold">{shop.mbway}</span>.</span>
                </div>
              )}
              <div className="flex items-start gap-2">
                <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>Recebeste um email de confirmação. O cancelamento é grátis até 2 dias antes — depois disso tem uma taxa.</span>
              </div>
            </div>

            <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-left">
              <div className="text-xs font-semibold text-secondary/70 flex items-center gap-1.5 mb-2.5">
                <CalendarPlus className="w-4 h-4 text-primary" /> Adicionar à agenda
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <a
                  href={googleCalendarUrl(done, { location: shop.contacts?.address })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-primary/40 text-primary text-xs font-semibold hover:bg-primary/10 transition-colors min-h-[44px]"
                >
                  Google Calendar
                </a>
                <button
                  onClick={() => downloadICS(buildICS(done, { location: shop.contacts?.address }), 'marcacao-barbearia-sevilha.ics')}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 transition-colors min-h-[44px]"
                >
                  Ficheiro .ics (Apple / Outlook)
                </button>
              </div>
            </div>

            <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
              <button
                onClick={() => navigate('/minhas')}
                className="px-6 py-3 rounded-xl bg-primary text-black font-semibold text-sm hover:bg-primary/90 transition-colors min-h-[46px]"
              >
                Ver as minhas marcações
              </button>
              <button
                onClick={() => { setDone(null); navigate('/') }}
                className="px-6 py-3 rounded-xl border border-white/15 text-secondary/80 font-medium text-sm hover:bg-white/5 transition-colors min-h-[46px]"
              >
                Voltar ao início
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // ── Step guards: jump back to the first missing choice ──
  if (!loadingServices && stepIndex > idxOf('servico') && !service) return <Navigate to="/marcar" replace />
  if (hasMultiple && stepIndex > idxOf('profissional') && !barber) return <Navigate to="/marcar/profissional" replace />
  if (stepIndex > idxOf('data') && service && !dateStr) return <Navigate to="/marcar/data" replace />
  if (stepIndex > idxOf('hora') && service && dateStr && startMin === null) return <Navigate to="/marcar/hora" replace />

  const values = steps.map(s => {
    switch (s.key) {
      case 'servico': return service?.name || null
      case 'profissional': return barber?.name || null
      case 'data': return dateStr ? formatDayLabel(dateStr) : null
      case 'hora': return startMin !== null ? minToHHMM(startMin) : null
      default: return null
    }
  })

  return (
    <div className="h-full overflow-y-auto px-4 md:px-8 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-10">
      <div className="max-w-4xl mx-auto w-full pt-4 md:pt-8">
        {/* Back + stepper */}
        <div className="flex items-center gap-3">
          <button
            onClick={goBack}
            className="shrink-0 h-11 pl-3 pr-4 rounded-xl border border-white/10 bg-white/[0.03] text-secondary/80 text-sm font-medium flex items-center gap-1.5 hover:bg-white/[0.07] hover:text-secondary transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Voltar
          </button>
          <div className="text-xs text-secondary/40">Passo {stepIndex + 1} de {steps.length}</div>
        </div>

        <div className="mt-4 grid gap-1.5 md:gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
          {steps.map((s, i) => {
            const state = i < stepIndex ? 'done' : i === stepIndex ? 'current' : 'todo'
            const Icon = s.icon
            return (
              <button
                key={s.key}
                disabled={i >= stepIndex}
                onClick={() => navigate(s.path)}
                className={`rounded-xl border px-2 py-2 text-left transition-colors min-w-0 ${
                  state === 'current'
                    ? 'border-primary bg-primary/15'
                    : state === 'done'
                      ? 'border-primary/30 bg-white/[0.03] hover:bg-primary/10'
                      : 'border-white/5 bg-white/[0.02]'
                }`}
              >
                <div className={`h-1 rounded-full mb-2 ${state === 'todo' ? 'bg-white/10' : 'bg-primary'}`} />
                <div className={`flex items-center gap-1 text-[10px] md:text-xs font-semibold uppercase tracking-wide ${state === 'todo' ? 'text-secondary/30' : 'text-primary'}`}>
                  {state === 'done' ? <Check className="w-3 h-3 shrink-0" /> : <Icon className="w-3 h-3 shrink-0" />}
                  <span className="truncate">{s.label}</span>
                </div>
                <div className="text-[11px] md:text-xs text-secondary/70 truncate mt-0.5 min-h-[1rem]">
                  {i < stepIndex ? values[i] : ''}
                </div>
              </button>
            )
          })}
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
        )}

        {/* ── Step 1: service ── */}
        {step.key === 'servico' && (
          <section key="servico" className="mt-6 rise-in">
            <h1 className="font-display text-4xl md:text-5xl text-secondary">Escolhe o <span className="text-primary">serviço</span></h1>
            {loadingServices ? (
              <div className="mt-4 flex items-center gap-2 text-secondary/40 text-sm"><Loader2 className="w-4 h-4 animate-spin" /> A carregar serviços…</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-5">
                {services.map(s => {
                  const selected = s.id === serviceId
                  return (
                    <button
                      key={s.id}
                      onClick={() => pickService(s)}
                      className={`text-left rounded-2xl border p-5 transition-all flex items-center gap-4 ${
                        selected
                          ? 'border-primary bg-primary/15'
                          : 'border-white/10 bg-white/[0.03] hover:border-primary/40 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                        <Scissors className="w-5 h-5 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-secondary">{s.name}</div>
                        <div className="mt-0.5 flex items-center gap-1 text-xs text-secondary/45">
                          <Clock className="w-3 h-3" /> {durationLabel(s.durationMin)}
                        </div>
                      </div>
                      <div className="text-primary font-display text-2xl leading-none text-right">{euros(s.price)}</div>
                      <ChevronRight className="w-4 h-4 text-secondary/30 shrink-0" />
                    </button>
                  )
                })}
              </div>
            )}
            {service?.kind === 'custom' && (
              <div className="mt-4 rounded-2xl border border-primary/30 bg-primary/5 p-4 rise-in">
                <label className="text-xs font-semibold text-primary uppercase tracking-wider">O que pretendes?</label>
                <textarea
                  value={customNote}
                  onChange={e => setCustomNote(e.target.value)}
                  placeholder="Ex: corte infantil, risco ao lado, sobrancelhas…"
                  rows={2}
                  className="mt-2 w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60 resize-none"
                />
                <div className="mt-2 flex items-center gap-1.5 text-[11px] text-secondary/45">
                  <Info className="w-3.5 h-3.5" /> O preço será definido na barbearia (sob consulta).
                </div>
                <button
                  disabled={!customNote.trim()}
                  onClick={() => navigate(hasMultiple ? '/marcar/profissional' : '/marcar/data')}
                  className="mt-3 w-full sm:w-auto px-6 py-3 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 disabled:opacity-40 transition-colors flex items-center justify-center gap-2 min-h-[46px]"
                >
                  Continuar <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </section>
        )}

        {/* ── Step 1b: professional (only when several staff members) ── */}
        {step.key === 'profissional' && (
          <section key="profissional" className="mt-6 rise-in">
            <h1 className="font-display text-4xl md:text-5xl text-secondary">Escolhe o <span className="text-primary">profissional</span></h1>
            <p className="text-sm text-secondary/45 mt-1">Quem te atende — cada profissional tem o seu próprio horário.</p>
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {availableStaff.map(b => {
                const selected = b.id === barber?.id
                return (
                  <button
                    key={b.id}
                    onClick={() => pickBarber(b.id)}
                    className={`text-left rounded-2xl border p-5 transition-all flex items-center gap-4 ${
                      selected
                        ? 'border-primary bg-primary/15'
                        : 'border-white/10 bg-white/[0.03] hover:border-primary/40 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                      <UserRound className="w-5 h-5 text-primary" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-secondary">{b.name}</div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-secondary/30 shrink-0" />
                  </button>
                )
              })}
            </div>
          </section>
        )}

        {/* ── Step 2: day ── */}
        {step.key === 'data' && service && (
          <section key="data" className="mt-6 rise-in">
            <h1 className="font-display text-4xl md:text-5xl text-secondary">Escolhe o <span className="text-primary">dia</span></h1>
            <p className="text-sm text-secondary/45 mt-1">Dias de férias aparecem desativados.</p>
            {bookingLimit && (
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs text-primary">
                <Info className="w-3.5 h-3.5" /> Marcações abertas até {formatDayLong(bookingLimit)}
              </div>
            )}
            {days.length === 0 && (
              <p className="mt-4 text-sm text-secondary/45">De momento não há dias abertos para marcação. Volta mais tarde.</p>
            )}
            {activeMonth && (() => {
              const MONTHS_PT = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
              const thisYear = new Date().getFullYear()
              const idx = monthGroups.findIndex(x => x.key === activeMonth.key)
              const prev = monthGroups[idx - 1]
              const next = monthGroups[idx + 1]
              return [activeMonth].map(g => (
                <div key={g.key} className="mt-6">
                  <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1 mb-4">
                    {monthGroups.map(m => (
                      <button
                        key={m.key}
                        onClick={() => setMonthKey(m.key)}
                        className={`shrink-0 rounded-full border px-4 py-2 text-sm min-h-[40px] transition-all ${
                          m.key === g.key
                            ? 'border-primary bg-primary text-black font-semibold'
                            : 'border-white/10 bg-white/[0.03] text-secondary/70 hover:border-primary/50'
                        }`}
                      >
                        {MONTHS_PT[m.month].slice(0, 3)}{m.year !== thisYear ? ` ${String(m.year).slice(2)}` : ''}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-3 mb-3">
                    <button
                      onClick={() => prev && setMonthKey(prev.key)}
                      disabled={!prev}
                      aria-label="Mês anterior"
                      className="w-11 h-11 rounded-xl border border-white/10 flex items-center justify-center text-secondary/70 hover:border-primary/50 disabled:opacity-20 disabled:cursor-not-allowed"
                    >
                      <ChevronRight className="w-4 h-4 rotate-180" />
                    </button>
                    <h2 className="flex-1 text-center font-display text-2xl text-secondary">
                      {MONTHS_PT[g.month]}{g.year !== thisYear && <span className="text-secondary/40"> {g.year}</span>}
                    </h2>
                    <button
                      onClick={() => next && setMonthKey(next.key)}
                      disabled={!next}
                      aria-label="Mês seguinte"
                      className="w-11 h-11 rounded-xl border border-white/10 flex items-center justify-center text-secondary/70 hover:border-primary/50 disabled:opacity-20 disabled:cursor-not-allowed"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
              {g.items.map(d => {
                const ds = dateToStr(d)
                const selected = ds === dateStr
                const vac = isVacationDate(shop.vacations, ds)
                const dh = hoursForDate(barberHoursObj, ds)
                const off = vac || dh.closed
                const isToday = ds === dateToStr(new Date())
                return (
                  <button
                    key={ds}
                    disabled={off}
                    onClick={() => pickDay(ds)}
                    title={dh.special ? dh.label : undefined}
                    className={`relative rounded-xl border py-3 flex flex-col items-center gap-0.5 transition-all min-h-[72px] ${
                      off
                        ? 'border-white/5 bg-white/[0.02] text-secondary/25 cursor-not-allowed'
                        : selected
                          ? 'border-primary bg-primary text-black'
                          : 'border-white/10 bg-white/[0.03] text-secondary/75 hover:border-primary/50 hover:bg-primary/10'
                    }`}
                  >
                    <span className="text-[10px] uppercase tracking-wider opacity-70">{isToday ? 'Hoje' : weekdayShort(d)}</span>
                    <span className="font-display text-2xl leading-none">{d.getDate()}</span>
                    <span className="text-[9px] opacity-60">{vac ? 'Férias' : dh.closed ? 'Fechado' : dh.special ? 'Especial' : formatDayLabel(ds).split(' ')[1]}</span>
                    {dh.special && !vac && !dh.closed && !selected && (
                      <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-primary" />
                    )}
                  </button>
                )
              })}
            </div>
                </div>
              ))
            })()}
          </section>
        )}

        {/* ── Step 3: time ── */}
        {step.key === 'hora' && service && dateStr && (
          <section key="hora" className="mt-6 rise-in">
            <h1 className="font-display text-4xl md:text-5xl text-secondary">Escolhe a <span className="text-primary">hora</span></h1>
            <p className="text-sm text-secondary/45 mt-1">
              {formatDayLong(dateStr)}
              {dayHours && !dayHours.closed && ` · ${minToHHMM(dayHours.open)}–${minToHHMM(dayHours.close)}`} · serviço de {durationLabel(duration)}
            </p>
            {dayHours?.special && !dayHours.closed && !vacationDay && (
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs text-primary">
                <Info className="w-3.5 h-3.5" /> Horário especial: {dayHours.label}
              </div>
            )}
            {vacationDay ? (
              <div className="mt-5 rounded-2xl border border-primary/30 bg-primary/5 p-4 flex items-start gap-2 text-sm text-secondary/70">
                <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>A barbearia está de férias neste dia — sem marcações disponíveis. Volta atrás e escolhe outro dia.</span>
              </div>
            ) : (
              <>
                <div className="mt-5 grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
                  {slots.map(({ t, free }) => (
                    <button
                      key={t}
                      disabled={!free}
                      onClick={() => pickTime(t)}
                      className={`rounded-lg py-2.5 text-sm font-medium transition-all min-h-[44px] ${
                        t === startMin
                          ? 'bg-primary text-black font-bold'
                          : free
                            ? 'border border-primary/35 text-primary hover:bg-primary/15'
                            : 'border border-white/5 bg-white/[0.03] text-secondary/20 cursor-not-allowed line-through'
                      }`}
                    >
                      {minToHHMM(t)}
                    </button>
                  ))}
                </div>
                {slots.every(s => !s.free) && (
                  <p className="mt-4 text-sm text-secondary/45">Sem blocos livres neste dia com a duração escolhida — volta atrás e tenta outro dia.</p>
                )}
                <div className="mt-4 flex items-center gap-4 text-[11px] text-secondary/40">
                  <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded border border-primary/35 inline-block" /> Livre</span>
                  <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-white/5 border border-white/10 inline-block" /> Ocupado / bloqueado</span>
                </div>
              </>
            )}
          </section>
        )}

        {/* ── Step 4: confirm ── */}
        {step.key === 'confirmar' && service && dateStr && startMin !== null && (
          <section key="confirmar" className="mt-6 rise-in max-w-xl">
            <h1 className="font-display text-4xl md:text-5xl text-secondary">Confirma a <span className="text-primary">marcação</span></h1>
            <div className="mt-5 rounded-3xl border border-primary/40 bg-primary/10 overflow-hidden">
              <div className="barber-stripes p-5">
                <div className="text-[11px] uppercase tracking-[0.2em] text-primary font-semibold">Resumo</div>
                <div className="font-display text-3xl text-secondary mt-1">
                  {service.kind === 'custom' ? `Outro: ${customNote.trim()}` : service.name}
                </div>
              </div>
              <div className="p-5 space-y-2.5 text-sm">
                {hasMultiple && barber && <Row label="Profissional" value={barber.name} />}
                <Row label="Data" value={formatDayLong(dateStr)} />
                <Row label="Hora" value={`${minToHHMM(startMin)} – ${minToHHMM(startMin + duration)}`} />
                <Row label="Duração" value={durationLabel(duration)} />
                <div className="flex justify-between items-end pt-2 border-t border-white/10">
                  <span className="text-secondary/45">Preço</span>
                  <span className="text-primary font-display text-3xl leading-none">{euros(service.price)}</span>
                </div>
              </div>
            </div>
            {shop.mbway && (
              <div className="mt-3 flex items-start gap-2 text-xs text-secondary/60">
                <Smartphone className="w-4 h-4 text-primary shrink-0" /> Pagamento via MbWay para {shop.mbway}.
              </div>
            )}
            <div className="mt-2 flex items-start gap-2 text-xs text-secondary/45">
              <Info className="w-4 h-4 text-primary shrink-0" /> Cancelamento grátis até 2 dias antes da marcação.
            </div>
            <button
              onClick={onConfirm}
              disabled={submitting}
              className="mt-5 w-full px-7 py-4 rounded-2xl bg-primary text-black font-bold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 min-h-[52px]"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Confirmar marcação
            </button>
          </section>
        )}
      </div>

      {/* Auth modal */}
      {phase === 'auth' && (
        <Modal>
          <div className="text-center">
            <div className="w-14 h-14 mx-auto rounded-full bg-primary/15 border border-primary/40 flex items-center justify-center mb-3">
              <UserRound className="w-7 h-7 text-primary" />
            </div>
            <h2 className="font-display text-3xl text-secondary">Cria a tua conta</h2>
            <p className="text-sm text-secondary/55 mt-2">
              Para marcares precisas de uma conta (email, Google ou Apple). A tua escolha fica guardada.
            </p>
            <button
              onClick={onSignIn}
              className="mt-5 w-full px-6 py-3.5 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 transition-colors min-h-[48px]"
            >
              Criar conta / Entrar
            </button>
            <button onClick={() => setPhase(null)} className="mt-3 w-full px-6 py-3 rounded-xl border border-white/15 text-secondary/70 text-sm hover:bg-white/5 transition-colors min-h-[44px]">
              Voltar
            </button>
          </div>
        </Modal>
      )}

      {/* Profile modal */}
      {phase === 'profile' && (
        <Modal>
          <h2 className="font-display text-3xl text-secondary">Os teus dados</h2>
          <p className="text-xs text-secondary/50 mt-1">Ficam guardados na tua conta para futuras marcações.</p>
          <div className="mt-4 space-y-3">
            <Field label="Nome completo">
              <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="input" placeholder="Ex: João Silva" />
            </Field>
            <Field label="Email (da conta)">
              <input value={auth.getCurrentUser()?.email || ''} disabled className="input opacity-50" />
            </Field>
            <Field label="Data de nascimento">
              <input type="date" value={form.birthDate} onChange={e => setForm(f => ({ ...f, birthDate: e.target.value }))} className="input" />
            </Field>
            <Field label="Contacto telefónico">
              <input type="tel" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} className="input" placeholder="Ex: 912 345 678" />
            </Field>
          </div>
          {error && <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</div>}
          <button
            onClick={onProfileSave}
            disabled={submitting}
            className="mt-5 w-full px-6 py-3.5 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 min-h-[48px]"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Guardar e confirmar
          </button>
          <button onClick={() => setPhase(null)} className="mt-3 w-full px-6 py-3 rounded-xl border border-white/15 text-secondary/70 text-sm hover:bg-white/5 transition-colors min-h-[44px]">
            Voltar
          </button>
        </Modal>
      )}

      <style>{`
        .input {
          width: 100%;
          border-radius: 0.75rem;
          background: rgb(0 0 0 / 0.4);
          border: 1px solid rgb(255 255 255 / 0.1);
          padding: 0.65rem 0.8rem;
          font-size: 0.875rem;
          color: rgb(var(--color-secondary));
          outline: none;
        }
        .input:focus { border-color: rgb(var(--color-primary) / 0.6); }
      `}</style>
    </div>
  )
}

function Row({ label, value }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-secondary/45">{label}</span>
      <span className="text-secondary font-medium text-right">{value}</span>
    </div>
  )
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="block text-[11px] font-semibold uppercase tracking-wider text-primary mb-1.5">{label}</span>
      {children}
    </label>
  )
}

function Modal({ children }) {
  return (
    <div
      className="app-modal fixed inset-0 z-40 bg-black/60 flex items-end md:items-center justify-center"
      style={{ height: 'var(--visual-height, 100dvh)' }}
    >
      <div
        className="w-full md:max-w-md bg-[rgb(26_22_19)] border border-white/10 rounded-t-3xl md:rounded-3xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] md:pb-6 overflow-y-auto"
        style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 2rem)' }}
      >
        {children}
      </div>
    </div>
  )
}
