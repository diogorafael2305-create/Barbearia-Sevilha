import { useMemo, useState } from 'react'
import { db } from '../lib/db'
import { email } from '../lib/email'
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock, Loader2, Plus, Scissors, UserRound, X } from 'lucide-react'
import { useServices, useHolds, useShopHours, STAFF_GROUP, getStaff, barberHours } from '../hooks/useShopData'
import {
  activeBreaks, buildSlots, dateToStr, durationLabel, euros, formatDayLong, holdsForDate, hoursForDate, isVacationDate, minToHHMM, monthGrid, monthLabel, nowMin, overlaps,
} from '../utils/time'

const WEEK_HEADER = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
const MAX_MONTHS_AHEAD = 12
import { SHOP_NAME } from './ShopLogo'

// Does this professional perform the given service? No list = does everything.
function barberOffersService(b, service) {
  if (!service || service.kind === 'custom') return true
  const ids = b?.serviceIds
  if (!Array.isArray(ids) || ids.length === 0) return true
  return ids.includes(service.id)
}

// Barber creates a booking on behalf of a client who can't do it themselves
// (walk-in, phone call). Email and birth date are optional here.
export default function WalkInBooking({ onClose, onCreated, lockedBarberId }) {
  const { services, loading } = useServices()
  const { holds } = useHolds()
  const { hours, shop } = useShopHours()

  const staff = useMemo(() => getStaff(shop), [shop])
  const hasMultiple = staff.length > 1

  const [serviceId, setServiceId] = useState(null)
  const [barberId, setBarberId] = useState(null)
  const [dateStr, setDateStr] = useState('')
  const [startMin, setStartMin] = useState(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [clientEmail, setClientEmail] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const service = services.find(s => s.id === serviceId) || null
  const duration = service?.durationMin || 30
  const effBarberId = lockedBarberId || barberId || staff[0]?.id || 'default'
  const barber = staff.find(b => b.id === effBarberId) || staff[0] || { id: 'default', name: 'Barbeiro' }
  // Professionals who actually perform the selected service.
  const availableStaff = useMemo(() => staff.filter(b => barberOffersService(b, service)), [staff, service])
  // A locked barber only sees the services they actually perform.
  const offeredServices = lockedBarberId ? services.filter(s => barberOffersService(barber, s)) : services

  const barberHoursObj = useMemo(() => barberHours(hours, barber), [hours, barber])

  // Resolve the chosen date's hours (special override wins).
  const resolvedDay = useMemo(() => {
    if (!dateStr) return null
    return hoursForDate(barberHoursObj, dateStr)
  }, [dateStr, barberHoursObj])

  // Is a given day closed for this professional (weekly closed day, special closed day, vacation)?
  function isClosedDay(ds) {
    if (isVacationDate(shop.vacations, ds)) return true
    return hoursForDate(barberHoursObj, ds).closed
  }

  // Month shown in the date calendar.
  const todayDate = new Date()
  const firstMonth = new Date(todayDate.getFullYear(), todayDate.getMonth(), 1)
  const lastMonth = new Date(todayDate.getFullYear(), todayDate.getMonth() + MAX_MONTHS_AHEAD, 1)
  const [viewMonth, setViewMonth] = useState(firstMonth)
  const canPrev = viewMonth > firstMonth
  const canNext = viewMonth < lastMonth
  function shiftMonth(n) {
    setViewMonth(v => new Date(v.getFullYear(), v.getMonth() + n, 1))
  }
  const todayStr = dateToStr(todayDate)

  const slots = useMemo(() => {
    if (!service || !resolvedDay || resolvedDay.closed || isVacationDate(shop.vacations, dateStr)) return []
    const dayHolds = holdsForDate(holds, dateStr, effBarberId)
    const isToday = dateStr === dateToStr(new Date())
    const now = nowMin()
    const breaks = activeBreaks(resolvedDay)
    return buildSlots({ open: resolvedDay.open, close: resolvedDay.close, stepMin: hours.stepMin }).map(t => {
      const end = t + duration
      let free = true
      if (end > resolvedDay.close) free = false
      else if (isToday && t <= now) free = false
      else if (dayHolds.some(h => overlaps(t, end, h.startMin, h.endMin))) free = false
      else if (breaks.some(b => overlaps(t, end, b.start, b.end))) free = false
      return { t, free }
    })
  }, [service, duration, holds, resolvedDay, dateStr, hours, shop.vacations, effBarberId])

  async function create() {
    setError('')
    if (!service) { setError('Escolhe um serviço.'); return }
    if (!dateStr) { setError('Escolhe o dia.'); return }
    if (startMin === null) { setError('Escolhe a hora.'); return }
    if (!name.trim()) { setError('Escreve o nome do cliente.'); return }
    if (!phone.trim()) { setError('Escreve o contacto telefónico do cliente.'); return }
    setBusy(true)
    try {
      const endMin = startMin + duration
      const holdId = `hold:${effBarberId}:${dateStr}:${startMin}`
      const holdData = {
        date: dateStr, startMin, endMin, kind: 'booking', barberId: effBarberId,
        serviceName: service.name, startLabel: minToHHMM(startMin), endLabel: minToHHMM(endMin),
      }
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
          serviceName: service.name,
          price: service.price ?? null,
          priceLabel: euros(service.price),
          date: dateStr,
          startMin, endMin,
          startLabel: minToHHMM(startMin),
          endLabel: minToHHMM(endMin),
          durationMin: duration,
          clientName: name.trim(),
          clientPhone: phone.trim(),
          clientEmail: clientEmail.trim(),
          clientUserId: '',
          birthDate: birthDate || '',
          barberId: effBarberId,
          barberName: barber.name,
          status: 'confirmed',
          holdId,
          walkIn: true,
        }, undefined, { groupId: STAFF_GROUP, visibleTo: 'creator-and-admin' })
      } catch (e) {
        await db.deleteShared('holds', holdId).catch(() => {})
        throw e
      }

      if (clientEmail.trim()) {
        const mbwayLine = shop.mbway ? `\n\nPagamento: MbWay para ${shop.mbway} (${booking.priceLabel}).` : ''
        await email.send({
          to: clientEmail.trim(),
          subject: `💈 Marcação confirmada — ${SHOP_NAME}`,
          body: `Olá ${name.trim()},\n\nA tua marcação está confirmada:\n\nServiço: ${booking.serviceName}\nData: ${formatDayLong(booking.date)}\nHora: ${booking.startLabel} – ${booking.endLabel}\nPreço: ${booking.priceLabel}${mbwayLine}\n\nObrigado pela preferência!\n${SHOP_NAME}`,
          idempotencyKey: `booking-${booking.id}`,
        }).catch(() => {})
      }

      // Notify the professional who will do this service, if they have an email.
      if (barber?.email) {
        await email.send({
          to: barber.email,
          subject: `💈 Nova marcação — ${name.trim()}`,
          body: `Nova marcação na Barbearia Sevilha!\n\nCliente: ${name.trim()}\nServiço: ${booking.serviceName}\nData: ${formatDayLong(booking.date)}\nHora: ${booking.startLabel} – ${booking.endLabel}\nPreço: ${booking.priceLabel}\nTelefone: ${phone.trim()}`,
          idempotencyKey: `barber-${booking.id}-${effBarberId}`,
        }).catch(() => {})
      }

      if (onCreated) onCreated(booking)
    } catch {
      setError('Não foi possível criar a marcação. O horário pode estar ocupado.')
    }
    setBusy(false)
  }

  return (
    <div
      className="app-modal fixed inset-0 z-50 bg-[rgb(var(--color-bg))] flex flex-col"
      style={{ height: 'var(--visual-height, 100dvh)' }}
    >
      <div className="shrink-0 border-b border-white/10 bg-[rgb(var(--color-bg))] pt-[calc(env(safe-area-inset-top,0px)+0.75rem)]">
        <div className="max-w-lg mx-auto w-full px-5 py-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-3xl text-secondary">Marcar por um cliente</h2>
            <p className="text-xs text-secondary/50 mt-1">Para um cliente que liga ou não consegue marcar sozinho.</p>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-lg border border-white/10 flex items-center justify-center text-secondary/50 hover:bg-white/5 shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-lg mx-auto w-full px-5 py-5 pb-[calc(2rem+env(safe-area-inset-bottom,0px))]">
          <div className="space-y-4">
            {/* Service */}
            <div>
              <Label>Serviço</Label>
              {loading ? (
                <div className="text-xs text-secondary/40 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> A carregar…</div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {offeredServices.map(s => (
                    <button
                      key={s.id}
                      onClick={() => {
                        setServiceId(s.id)
                        setStartMin(null)
                        // reset the professional to the first one who offers this service
                        const first = staff.find(b => barberOffersService(b, s)) || staff[0]
                        setBarberId(first?.id || 'default')
                      }}
                      className={`rounded-xl border p-3 text-left text-sm transition-colors ${serviceId === s.id ? 'border-primary bg-primary/15' : 'border-white/10 bg-white/[0.03] hover:border-primary/40'}`}
                    >
                      <div className="font-semibold text-secondary truncate">{s.name}</div>
                      <div className="text-[11px] text-secondary/45 mt-0.5">{euros(s.price)} · {durationLabel(s.durationMin)}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Barber */}
            {hasMultiple && !lockedBarberId && (
              <div>
                <Label>Profissional</Label>
                <div className="flex flex-wrap gap-2">
                  {availableStaff.map(b => (
                    <button
                      key={b.id}
                      onClick={() => { setBarberId(b.id); setStartMin(null) }}
                      className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${barberId === b.id ? 'border-primary bg-primary/15 text-primary' : 'border-white/10 text-secondary/70 hover:bg-white/5'}`}
                    >
                      {b.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Date */}
            <div>
              <Label>Dia</Label>
              <div className="rounded-2xl border border-white/10 bg-black/20 p-3">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    disabled={!canPrev}
                    aria-label="Mês anterior"
                    className="w-10 h-10 rounded-lg border border-white/10 flex items-center justify-center text-secondary/60 hover:bg-white/5 disabled:opacity-25 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <div className="font-display text-xl text-secondary uppercase text-center">{monthLabel(viewMonth)}</div>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    disabled={!canNext}
                    aria-label="Mês seguinte"
                    className="w-10 h-10 rounded-lg border border-white/10 flex items-center justify-center text-secondary/60 hover:bg-white/5 disabled:opacity-25 disabled:cursor-not-allowed"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-1.5 mb-1.5">
                  {WEEK_HEADER.map(w => (
                    <div key={w} className="text-center text-[10px] font-bold uppercase tracking-wider text-secondary/40">{w}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {monthGrid(viewMonth).flat().map(d => {
                    const ds = dateToStr(d)
                    if (d.getMonth() !== viewMonth.getMonth()) return <div key={ds} />
                    const past = ds < todayStr
                    const closed = !past && isClosedDay(ds)
                    const selected = ds === dateStr
                    const disabled = past || closed
                    return (
                      <button
                        key={ds}
                        type="button"
                        disabled={disabled}
                        onClick={() => { setDateStr(ds); setStartMin(null) }}
                        className={`rounded-lg border min-h-[44px] py-1.5 flex flex-col items-center justify-center transition-colors ${
                          selected ? 'border-primary bg-primary text-black font-bold'
                          : closed ? 'border-red-500/20 bg-red-500/[0.06] text-red-300/50 cursor-not-allowed'
                          : past ? 'border-transparent text-secondary/20 cursor-not-allowed'
                          : 'border-white/10 bg-white/[0.03] text-secondary/80 hover:border-primary/40'
                        } ${ds === todayStr && !selected ? 'ring-1 ring-primary/50' : ''}`}
                      >
                        <span className="text-sm leading-none">{d.getDate()}</span>
                        {closed && <span className="text-[8px] uppercase mt-0.5 leading-none">Fechado</span>}
                      </button>
                    )
                  })}
                </div>
              </div>
              {dateStr && (
                <div className="mt-2 text-xs text-secondary/60 flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-primary" /> {formatDayLong(dateStr)}
                </div>
              )}
            </div>

            {/* Time */}
            {dateStr && (isVacationDate(shop.vacations, dateStr) || (resolvedDay && resolvedDay.closed)) ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2 text-xs text-amber-200">
                {isVacationDate(shop.vacations, dateStr) ? 'Este dia está de férias.' : 'A barbearia está fechada neste dia.'}
              </div>
            ) : dateStr && resolvedDay && !resolvedDay.closed && (
              <div>
                <Label>Hora</Label>
                {slots.length === 0 ? (
                  <p className="text-xs text-secondary/45">Sem blocos livres neste dia.</p>
                ) : (
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                    {slots.map(({ t, free }) => (
                      <button
                        key={t}
                        disabled={!free}
                        onClick={() => setStartMin(t)}
                        className={`rounded-lg py-2 text-xs font-medium transition-colors min-h-[38px] ${startMin === t ? 'bg-primary text-black font-bold' : free ? 'border border-primary/35 text-primary hover:bg-primary/15' : 'border border-white/5 bg-white/[0.03] text-secondary/20 line-through cursor-not-allowed'}`}
                      >
                        {minToHHMM(t)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Client details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label>Nome do cliente *</Label>
                <input value={name} onChange={e => setName(e.target.value)} placeholder="Ex: João Silva" className="field" />
              </div>
              <div>
                <Label>Telefone *</Label>
                <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Ex: 912 345 678" className="field" />
              </div>
              <div>
                <Label>Email (opcional)</Label>
                <input type="email" value={clientEmail} onChange={e => setClientEmail(e.target.value)} placeholder="Para enviar confirmação" className="field" />
              </div>
              <div>
                <Label>Nascimento (opcional)</Label>
                <input type="date" value={birthDate} onChange={e => setBirthDate(e.target.value)} className="field" />
              </div>
            </div>

            {error && <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</div>}

            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                onClick={create}
                disabled={busy}
                className="w-full px-6 py-3.5 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 min-h-[48px]"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Criar marcação
              </button>
              <button
                onClick={onClose}
                disabled={busy}
                className="w-full px-6 py-3 rounded-xl border border-white/10 text-secondary/70 font-semibold text-sm hover:bg-white/5 disabled:opacity-50 transition-colors min-h-[44px]"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      </div>

      <style>{`
        .field {
          width: 100%;
          border-radius: 0.75rem;
          background: rgb(0 0 0 / 0.4);
          border: 1px solid rgb(255 255 255 / 0.1);
          padding: 0.6rem 0.8rem;
          font-size: 0.875rem;
          color: rgb(var(--color-secondary));
          outline: none;
        }
        .field:focus { border-color: rgb(var(--color-primary) / 0.6); }
      `}</style>
    </div>
  )
}

function Label({ children }) {
  return <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1.5">{children}</span>
}
