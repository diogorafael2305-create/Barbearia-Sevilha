import { useEffect, useState } from 'react'
import { BellRing, CalendarOff, Check, Coffee, Loader2, Pencil, Phone, Plus, Settings2, Smartphone, Star, Store, Trash2, Users, UtensilsCrossed } from 'lucide-react'
import { db } from '../lib/db'
import { schedule } from '../lib/schedule'
import { useServices, useShopHours, useIsOwner, saveShopConfig, STAFF_GROUP, getStaff } from '../hooks/useShopData'
import BarbersAccessSettings from '../components/BarbersAccessSettings'
import { activeBreaks, BREAK_LABELS, breakApplies, DEFAULT_BREAKS, dateToStr, durationLabel, formatDayLong, minToHHMM, hhmmToMin, normBreak, strToDate } from '../utils/time'
import HomeMediaSettings from '../components/HomeMediaSettings'
import AnnouncementsSettings from '../components/AnnouncementsSettings'
import StaffSettings from '../components/StaffSettings'

const WEEKDAY_NAMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

export default function BarberSettings() {
  const { services, loading } = useServices()
  const { hours, shop } = useShopHours()
  const isOwner = useIsOwner()

  // One-time (idempotent) move of older services into the staff group, so an
  // approved barber can edit them too. Runs only on the owner's session; the old
  // rows are archived (hidden), never deleted.
  useEffect(() => {
    if (!isOwner || loading) return
    const old = services.filter(s => !s.g)
    if (!old.length) return
    ;(async () => {
      for (const s of old) {
        try {
          const copy = {}
          for (const [k, v] of Object.entries(s)) if (k !== 'id' && !k.startsWith('_')) copy[k] = v
          await db.upsertShared('services', { ...copy, g: true }, `${s.id}-g`, { groupId: STAFF_GROUP })
          await db.updateShared('services', s.id, { archived: true })
        } catch { /* retry next time */ }
      }
    })()
  }, [isOwner, loading, services.map(s => s.id + (s.g ? 'g' : '')).join(',')])

  const [saving, setSaving] = useState(null) // service id | 'hours' | 'mbway' | 'contacts' | 'vacations'
  const [drafts, setDrafts] = useState({}) // serviceId -> { price, durationMin }
  const [hoursDraft, setHoursDraft] = useState(null) // { stepMin, blockMin, days: [...] }
  const [newSvc, setNewSvc] = useState(null) // { name, price, durationMin }
  const [mbway, setMbway] = useState('')
  const [contact, setContact] = useState({ phone: '', email: '', address: '' })
  const [payMethods, setPayMethods] = useState([])
  const [newPay, setNewPay] = useState('')
  const [extraInfo, setExtraInfo] = useState('')
  const [staffDraft, setStaffDraft] = useState(null) // { id, name, days } | null
  const [vacDraft, setVacDraft] = useState(null) // { label, start, end }
  const [spDraft, setSpDraft] = useState(null) // { date, label, closed, open, close }
  const [msg, setMsg] = useState('')

  useEffect(() => { setMbway(shop.mbway || '') }, [shop.mbway])
  useEffect(() => {
    setContact({ phone: shop.contacts?.phone || '', email: shop.contacts?.email || '', address: shop.contacts?.address || '' })
  }, [shop.contacts?.phone, shop.contacts?.email, shop.contacts?.address])
  useEffect(() => { setPayMethods(shop.paymentMethods || []) }, [shop.paymentMethods])
  useEffect(() => { setExtraInfo(shop.extraInfo || '') }, [shop.extraInfo])

  const h = hoursDraft || {
    stepMin: hours.stepMin,
    blockMin: hours.blockMin,
    days: hours.days.map(d => ({ ...d })),
  }

  function draft(s) {
    return drafts[s.id] || { price: s.price ?? '', durationMin: s.durationMin ?? 30 }
  }

  async function saveService(s) {
    setSaving(s.id); setMsg('')
    const d = draft(s)
    const price = d.price === '' || d.price === null ? null : Number(d.price)
    const durationMin = Math.max(5, Number(d.durationMin) || 30)
    try {
      await db.updateShared('services', s.id, { price, durationMin })
      setDrafts(dr => { const n = { ...dr }; delete n[s.id]; return n })
      setMsg(`"${s.name}" atualizado — o calendário adapta-se automaticamente.`)
    } catch { setMsg('Não foi possível guardar. Tenta novamente.') }
    setSaving(null)
  }

  async function toggleActive(s) {
    setSaving(s.id)
    try { await db.updateShared('services', s.id, { active: s.active === false }) } catch { /* ignore */ }
    setSaving(null)
  }

  async function addService() {
    if (!newSvc?.name?.trim()) return
    setSaving('new'); setMsg('')
    try {
      const price = newSvc.price === '' || newSvc.price === null ? null : Number(newSvc.price)
      await db.insertShared('services', {
        name: newSvc.name.trim(),
        price,
        durationMin: Math.max(5, Number(newSvc.durationMin) || 30),
        kind: 'fixed',
        active: true,
        order: (services.length + 1),
        g: true,
      }, undefined, { groupId: STAFF_GROUP })
      setNewSvc(null)
      setMsg('Novo serviço adicionado.')
    } catch { setMsg('Não foi possível adicionar o serviço.') }
    setSaving(null)
  }

  function setGlobal(field, value) {
    setHoursDraft({ ...h, [field]: value })
  }

  function setDayField(dow, field, value) {
    setHoursDraft({
      ...h,
      days: h.days.map((d, i) => (i === dow ? { ...d, [field]: value } : d)),
    })
  }

  function copyToAll(dow) {
    const src = h.days[dow]
    setHoursDraft({
      ...h,
      days: h.days.map(d => ({ ...d, open: src.open, close: src.close, lunch: normBreak(src.lunch, 'lunch'), dinner: normBreak(src.dinner, 'dinner') })),
    })
  }

  async function saveHours() {
    setSaving('hours'); setMsg('')
    try {
      await saveShopConfig({
        stepMin: h.stepMin,
        blockMin: h.blockMin,
        days: h.days.map(d => ({
          open: d.open, close: d.close, closed: !!d.closed,
          lunch: normBreak(d.lunch, 'lunch'), dinner: normBreak(d.dinner, 'dinner'),
        })),
        specialDays: hours.specialDays || [],
      })
      setHoursDraft(null)
      setMsg('Horário de funcionamento guardado.')
    } catch { setMsg('Não foi possível guardar o horário.') }
    setSaving(null)
  }

  async function saveMbway() {
    setSaving('mbway'); setMsg('')
    try {
      await saveShopConfig({ mbway: mbway.trim() })
      setMsg('Contacto MbWay guardado — aparece aos clientes no pagamento.')
    } catch { setMsg('Não foi possível guardar o MbWay.') }
    setSaving(null)
  }

  async function saveContacts() {
    setSaving('contacts'); setMsg('')
    try {
      await saveShopConfig({
        contacts: { phone: contact.phone.trim(), email: contact.email.trim(), address: contact.address.trim() },
        paymentMethods: payMethods.map(p => p.trim()).filter(Boolean),
        extraInfo: extraInfo.trim(),
      })
      setMsg('Guardado — aparece na página inicial.')
    } catch { setMsg('Não foi possível guardar os contactos.') }
    setSaving(null)
  }

  function addPaymentMethod() {
    const v = newPay.trim()
    if (!v) return
    if (payMethods.some(p => p.toLowerCase() === v.toLowerCase())) { setNewPay(''); return }
    setPayMethods([...payMethods, v])
    setNewPay('')
  }

  function removePaymentMethod(m) {
    setPayMethods(payMethods.filter(p => p !== m))
  }

  async function saveVacations(next) {
    setSaving('vacations'); setMsg('')
    try {
      await saveShopConfig({ vacations: next })
      setMsg('Férias atualizadas — o calendário de marcações já as bloqueia.')
    } catch { setMsg('Não foi possível guardar as férias.') }
    setSaving(null)
  }

  function addVacation() {
    if (!vacDraft?.start || !vacDraft?.end) return
    if (vacDraft.end < vacDraft.start) { setMsg('A data de fim não pode ser anterior à de início.'); return }
    const v = {
      id: `v${Date.now()}`,
      label: vacDraft.label?.trim() || 'Férias',
      start: vacDraft.start,
      end: vacDraft.end,
    }
    saveVacations([...(shop.vacations || []), v])
    setVacDraft(null)
  }

  function removeVacation(id) {
    saveVacations((shop.vacations || []).filter(v => v.id !== id))
  }

  // ── Special-date hours (Christmas, holidays…) — override the normal schedule ──
  async function saveSpecialDays(next, okMsg) {
    setSaving('special'); setMsg('')
    try {
      await saveShopConfig({ specialDays: next })
      setMsg(okMsg)
    } catch { setMsg('Não foi possível guardar o horário especial.') }
    setSaving(null)
  }

  function startSpecial() {
    // Prefill with that weekday's normal hours once a date is picked.
    setSpDraft({ date: '', label: '', closed: false, open: 9 * 60, close: 13 * 60, lunch: normBreak(null, 'lunch'), dinner: normBreak(null, 'dinner') })
  }

  function pickSpecialDate(date) {
    if (!date) { setSpDraft(d => ({ ...d, date })); return }
    const normal = hours.days[strToDate(date).getDay()]
    setSpDraft(d => d.date ? { ...d, date } : {
      ...d, date, open: normal.open, close: normal.close,
      lunch: normBreak(normal.lunch, 'lunch'), dinner: normBreak(normal.dinner, 'dinner'),
    })
  }

  function editSpecial(s) {
    setSpDraft({
      date: s.date, label: s.label || '', closed: !!s.closed,
      open: typeof s.open === 'number' ? s.open : 9 * 60,
      close: typeof s.close === 'number' ? s.close : 13 * 60,
      lunch: normBreak(s.lunch, 'lunch'), dinner: normBreak(s.dinner, 'dinner'),
      editingId: s.id,
    })
  }

  function addSpecial() {
    if (!spDraft?.date) return
    if (!spDraft.closed && spDraft.close <= spDraft.open) { setMsg('A hora de fecho tem de ser depois da abertura.'); return }
    const entry = {
      id: spDraft.editingId || `s${Date.now()}`,
      date: spDraft.date,
      label: spDraft.label?.trim() || 'Horário especial',
      closed: !!spDraft.closed,
      open: spDraft.open,
      close: spDraft.close,
      lunch: normBreak(spDraft.lunch, 'lunch'),
      dinner: normBreak(spDraft.dinner, 'dinner'),
    }
    // One override per date — replace any existing one for the same day.
    const next = [...(hours.specialDays || []).filter(s => s.date !== entry.date && s.id !== entry.id), entry]
    saveSpecialDays(next, `Horário especial guardado para ${formatDayLong(entry.date)}.`)
    setSpDraft(null)
  }

  function removeSpecial(id) {
    saveSpecialDays((hours.specialDays || []).filter(s => s.id !== id), 'Dia removido — volta ao horário normal.')
  }

  // ── Reminder (owner-only: a daily email on the day of each booking) ──
  const [reminderBusy, setReminderBusy] = useState(false)
  async function toggleReminder() {
    if (!isOwner) return
    setReminderBusy(true); setMsg('')
    try {
      if (shop.reminderJobId) {
        await schedule.cancel(shop.reminderJobId).catch(() => {})
        await saveShopConfig({ reminderJobId: '' })
        setMsg('Lembrete desativado.')
      } else {
        const job = await schedule.create({
          daily: '08:00',
          action: 'email',
          to: { collection: 'bookings', field: 'clientEmail' },
          when: { dateField: 'date', inDays: 0 },
          subject: '💈 Hoje tens corte na Barbearia Sevilha',
          body: 'Olá {{clientName}}!\n\nSó para lembrar: tens marcação hoje às {{startLabel}}.\n\nServiço: {{serviceName}}\nPreço: {{priceLabel}}\n\nAté já!',
        })
        await saveShopConfig({ reminderJobId: job?.id || '' })
        setMsg('Lembrete ativado — os clientes recebem um email na manhã da marcação.')
      }
    } catch (e) {
      setMsg(`Não foi possível alterar o lembrete. ${e?.message || ''}`)
    }
    setReminderBusy(false)
  }

  // ── Staff / barbers roster ──
  async function saveStaff(next, okMsg) {
    setSaving('staff'); setMsg('')
    try {
      await saveShopConfig({ staff: next })
      setMsg(okMsg)
    } catch { setMsg('Não foi possível guardar a equipa.') }
    setSaving(null)
  }

  function addStaff() {
    if (!staffDraft?.name?.trim()) return
    const entry = {
      id: `st${Date.now()}`,
      name: staffDraft.name.trim(),
      active: true,
      days: (staffDraft.days || hours.days).map(d => ({ open: d.open, close: d.close, closed: !!d.closed, lunch: d.lunch, dinner: d.dinner })),
    }
    saveStaff([...(shop.staff || []), entry], `"${entry.name}" adicionado à equipa.`)
    setStaffDraft(null)
  }

  function removeStaff(s) {
    saveStaff((shop.staff || []).filter(x => x.id !== s.id), `"${s.name}" removido da equipa.`)
  }

  function toggleStaffActive(s) {
    const next = (shop.staff || []).map(x => x.id === s.id ? { ...x, active: x.active === false } : x)
    const active = next.find(x => x.id === s.id)?.active !== false
    saveStaff(next, `"${s.name}" ${active ? 'reativado' : 'desativado'}.`)
  }

  function setStaffDay(s, dow, patch) {
    setStaffDraft(d => ({
      ...d,
      days: (d.days || hours.days).map((x, i) => i === dow ? { ...x, ...patch } : x),
    }))
  }

  const todayStr = dateToStr(new Date())
  const upcomingSpecial = [...(hours.specialDays || [])].filter(s => s.date >= todayStr).sort((a, b) => a.date.localeCompare(b.date))
  const pastSpecial = (hours.specialDays || []).filter(s => s.date < todayStr)

  return (
    <div className="h-full overflow-y-auto px-4 md:px-8 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-10">
      <div className="max-w-3xl mx-auto w-full pt-6 md:pt-10 space-y-8">
        <div className="rise-in">
          <h1 className="font-display text-4xl text-secondary">Configurações</h1>
          <p className="text-secondary/45 text-xs mt-1">Serviços, durações e horário — o calendário de marcações adapta-se automaticamente.</p>
        </div>

        {msg && (
          <div className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 text-sm text-primary flex items-center gap-2 rise-in">
            <Check className="w-4 h-4 shrink-0" /> {msg}
          </div>
        )}

        {isOwner && <BarbersAccessSettings onMsg={setMsg} />}

        {isOwner && (
          <section className="rise-in">
            <h2 className="flex items-center gap-2 font-display text-2xl text-secondary uppercase">
              <BellRing className="w-5 h-5 text-primary" /> Lembretes
            </h2>
            <p className="text-secondary/40 text-xs mt-1">
              Envia automaticamente um email a cada cliente na manhã da marcação, a lembrar a hora do corte.
            </p>
            <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-secondary">Email no dia da marcação</div>
                <div className="text-xs text-secondary/45 mt-0.5">
                  {shop.reminderJobId ? 'Ativado — enviado às 08:00 no próprio dia.' : 'Desativado.'}
                </div>
              </div>
              <button
                onClick={toggleReminder}
                disabled={reminderBusy}
                className={`shrink-0 px-4 py-2.5 rounded-xl text-xs font-bold min-h-[44px] disabled:opacity-50 flex items-center gap-1.5 ${
                  shop.reminderJobId ? 'bg-primary text-black hover:bg-primary/90' : 'border border-primary/40 text-primary hover:bg-primary/10'
                }`}
              >
                {reminderBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {shop.reminderJobId ? 'Desativar' : 'Ativar'}
              </button>
            </div>
          </section>
        )}

        <HomeMediaSettings shop={shop} onMsg={setMsg} />

        <AnnouncementsSettings shop={shop} onMsg={setMsg} />

        <StaffSettings onMsg={setMsg} />

        {/* ── Services ── */}
        <section className="rise-in">
          <h2 className="flex items-center gap-2 font-display text-2xl text-secondary uppercase">
            <Settings2 className="w-5 h-5 text-primary" /> Serviços & duração
          </h2>
          <div className="mt-3 space-y-3">
            {loading && <div className="text-sm text-secondary/40 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> A carregar…</div>}
            {services.map(s => {
              const d = draft(s)
              const dirty = drafts[s.id] && (String(drafts[s.id].price) !== String(s.price ?? '') || Number(drafts[s.id].durationMin) !== Number(s.durationMin))
              return (
                <div key={s.id} className={`rounded-2xl border p-4 ${s.active === false ? 'border-white/5 bg-white/[0.01] opacity-50' : 'border-white/10 bg-white/[0.03]'}`}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="font-semibold text-sm text-secondary">{s.name}{s.kind === 'custom' && <span className="ml-2 text-[10px] uppercase tracking-wider text-primary/70">sob consulta</span>}</div>
                    <button
                      onClick={() => toggleActive(s)}
                      disabled={saving === s.id}
                      className="text-[11px] text-secondary/40 hover:text-secondary underline underline-offset-2"
                    >
                      {s.active === false ? 'reativar' : 'desativar'}
                    </button>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Preço (€)</span>
                      <input
                        type="number" min="0" step="0.5"
                        value={d.price}
                        disabled={s.kind === 'custom'}
                        placeholder={s.kind === 'custom' ? 'Sob consulta' : '0'}
                        onChange={e => setDrafts(dr => ({ ...dr, [s.id]: { ...d, price: e.target.value } }))}
                        className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary/60 disabled:opacity-40"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Duração (min)</span>
                      <input
                        type="number" min="5" step="5"
                        value={d.durationMin}
                        onChange={e => setDrafts(dr => ({ ...dr, [s.id]: { ...d, durationMin: e.target.value } }))}
                        className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary/60"
                      />
                    </label>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-[11px] text-secondary/35">Atual: {durationLabel(s.durationMin)}</span>
                    {dirty && (
                      <button
                        onClick={() => saveService(s)}
                        disabled={saving === s.id}
                        className="px-4 py-2 rounded-lg bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-50 min-h-[38px] flex items-center gap-1.5"
                      >
                        {saving === s.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Guardar
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {/* New service */}
          <div className="mt-4 rounded-2xl border border-dashed border-primary/30 p-4">
            <div className="flex items-center gap-2 text-primary text-xs font-bold uppercase tracking-wider">
              <Plus className="w-4 h-4" /> Novo serviço
            </div>
            {!newSvc ? (
              <button onClick={() => setNewSvc({ name: '', price: '', durationMin: 30 })} className="mt-3 text-sm text-secondary/60 hover:text-primary transition-colors">
                Adicionar serviço…
              </button>
            ) : (
              <div className="mt-3 space-y-3">
                <input
                  value={newSvc.name}
                  onChange={e => setNewSvc({ ...newSvc, name: e.target.value })}
                  placeholder="Nome do serviço"
                  className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="number" min="0" step="0.5"
                    value={newSvc.price}
                    onChange={e => setNewSvc({ ...newSvc, price: e.target.value })}
                    placeholder="Preço (€) — vazio = sob consulta"
                    className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
                  />
                  <input
                    type="number" min="5" step="5"
                    value={newSvc.durationMin}
                    onChange={e => setNewSvc({ ...newSvc, durationMin: e.target.value })}
                    placeholder="Duração (min)"
                    className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={addService}
                    disabled={saving === 'new' || !newSvc.name.trim()}
                    className="px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-40 min-h-[42px] flex items-center gap-1.5"
                  >
                    {saving === 'new' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />} Adicionar
                  </button>
                  <button onClick={() => setNewSvc(null)} className="px-4 py-2.5 rounded-xl border border-white/15 text-secondary/60 text-xs hover:bg-white/5 min-h-[42px]">
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ── Opening hours (per weekday) ── */}
        <section className="rise-in">
          <h2 className="flex items-center gap-2 font-display text-2xl text-secondary uppercase">
            <Store className="w-5 h-5 text-primary" /> Horário normal
          </h2>
          <p className="text-secondary/40 text-xs mt-1">O horário habitual de cada dia da semana. Para um dia em concreto (ex: Natal), usa os Horários especiais abaixo.</p>

          <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
            {WEEKDAY_NAMES.map((name, dow) => {
              const d = h.days[dow]
              return (
                <div
                  key={dow}
                  className={`rounded-xl border p-3 ${d.closed ? 'border-red-500/30 bg-red-500/5' : 'border-white/10 bg-white/[0.02]'}`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold text-sm text-secondary w-24 shrink-0">{name}</span>
                    <button
                      onClick={() => setDayField(dow, 'closed', !d.closed)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors min-h-[34px] shrink-0 ${
                        d.closed
                          ? 'bg-red-500/20 border-red-500/50 text-red-300'
                          : 'border-primary/40 text-primary hover:bg-primary/10'
                      }`}
                    >
                      {d.closed ? 'Fechado' : 'Aberto'}
                    </button>
                  </div>
                  {!d.closed && (
                    <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                      <label className="block">
                        <span className="block text-[9px] font-bold uppercase tracking-wider text-primary/70 mb-1">Abre às</span>
                        <input
                          type="time" step="900"
                          value={minToHHMM(d.open)}
                          onChange={e => e.target.value && setDayField(dow, 'open', hhmmToMin(e.target.value))}
                          className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-2 text-xs text-secondary focus:outline-none focus:border-primary/60"
                        />
                      </label>
                      <label className="block">
                        <span className="block text-[9px] font-bold uppercase tracking-wider text-primary/70 mb-1">Fecha às</span>
                        <input
                          type="time" step="900"
                          value={minToHHMM(d.close)}
                          onChange={e => e.target.value && setDayField(dow, 'close', hhmmToMin(e.target.value))}
                          className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-2 text-xs text-secondary focus:outline-none focus:border-primary/60"
                        />
                      </label>
                    </div>
                  )}
                  {!d.closed && (
                    <BreakEditor day={d} onChange={(key, br) => setDayField(dow, key, br)} />
                  )}
                  {!d.closed && (
                    <button
                      onClick={() => copyToAll(dow)}
                      className="mt-2 text-[10px] text-secondary/35 hover:text-primary underline underline-offset-2"
                    >
                      aplicar este horário a todos os dias abertos
                    </button>
                  )}
                </div>
              )
            })}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Blocos do calendário</span>
                <select
                  value={h.stepMin}
                  onChange={e => setGlobal('stepMin', Number(e.target.value))}
                  className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary/60"
                >
                  <option value={15}>15 em 15 min</option>
                  <option value={30}>30 em 30 min</option>
                  <option value={60}>60 em 60 min</option>
                </select>
              </label>
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Bloqueio manual (min)</span>
                <select
                  value={h.blockMin}
                  onChange={e => setGlobal('blockMin', Number(e.target.value))}
                  className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary/60"
                >
                  <option value={15}>15 min</option>
                  <option value={30}>30 min</option>
                  <option value={60}>60 min</option>
                  <option value={120}>120 min</option>
                </select>
              </label>
            </div>

            <div className="text-[11px] text-secondary/35">
              {h.days.map((d, i) => d.closed ? `${WEEKDAY_NAMES[i].slice(0, 3)}: fechado` : `${WEEKDAY_NAMES[i].slice(0, 3)}: ${minToHHMM(d.open)}–${minToHHMM(d.close)}${activeBreaks(d).length ? ` (pausa ${activeBreaks(d).map(b => `${minToHHMM(b.start)}–${minToHHMM(b.end)}`).join(', ')})` : ''}`).join(' · ')}
            </div>
            <button
              onClick={saveHours}
              disabled={saving === 'hours'}
              className="w-full px-5 py-3 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 disabled:opacity-50 min-h-[48px] flex items-center justify-center gap-2"
            >
              {saving === 'hours' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Guardar horário
            </button>
          </div>
        </section>

        {/* ── Special-date hours ── */}
        <section className="rise-in">
          <h2 className="flex items-center gap-2 font-display text-2xl text-secondary uppercase">
            <Star className="w-5 h-5 text-primary" /> Horários especiais
          </h2>
          <p className="text-secondary/40 text-xs mt-1">Muda o horário só de um dia específico (Natal, feriados…). Nos outros dias mantém-se o horário normal. Remove o dia para voltar ao normal.</p>
          <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
            {upcomingSpecial.length === 0 ? (
              <p className="text-sm text-secondary/40">Sem horários especiais — todos os dias seguem o horário normal.</p>
            ) : (
              <div className="space-y-2">
                {upcomingSpecial.map(s => (
                  <div key={s.id} className="rounded-xl border border-primary/25 bg-primary/[0.04] px-3 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-secondary truncate">{s.label}</div>
                      <div className="text-[11px] text-secondary/50">
                        {formatDayLong(s.date)} · {s.closed ? <span className="text-red-300">Fechado</span> : `${minToHHMM(s.open)}–${minToHHMM(s.close)}`}
                        {!s.closed && activeBreaks(s).map(b => ` · ${b.label} ${minToHHMM(b.start)}–${minToHHMM(b.end)}`).join('')}
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        onClick={() => editSpecial(s)}
                        disabled={saving === 'special'}
                        title="Editar"
                        aria-label="Editar"
                        className={`w-9 h-9 rounded-lg border flex items-center justify-center disabled:opacity-50 ${spDraft?.editingId === s.id ? 'border-primary bg-primary/15 text-primary' : 'border-white/15 text-secondary/70 hover:bg-white/5'}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => removeSpecial(s.id)}
                        disabled={saving === 'special'}
                        title="Voltar ao horário normal"
                        className="w-9 h-9 rounded-lg border border-red-500/40 text-red-300 flex items-center justify-center hover:bg-red-500/15 disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {pastSpecial.length > 0 && (
              <button
                onClick={() => saveSpecialDays(upcomingSpecial, 'Dias especiais passados removidos.')}
                disabled={saving === 'special'}
                className="text-[11px] text-secondary/35 hover:text-primary underline underline-offset-2"
              >
                limpar {pastSpecial.length} dia(s) especial(is) já passado(s)
              </button>
            )}

            {!spDraft ? (
              <button onClick={startSpecial} className="text-sm text-secondary/60 hover:text-primary transition-colors flex items-center gap-1.5 min-h-[40px]">
                <Plus className="w-4 h-4" /> Adicionar dia com horário especial
              </button>
            ) : (
              <div className="space-y-3 rounded-xl border border-dashed border-primary/30 p-3">
                {spDraft.editingId && (
                  <div className="text-[11px] font-bold uppercase tracking-wider text-primary flex items-center gap-1.5"><Pencil className="w-3.5 h-3.5" /> A editar horário especial</div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Dia</span>
                    <input
                      type="date"
                      min={todayStr}
                      value={spDraft.date}
                      onChange={e => pickSpecialDate(e.target.value)}
                      className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary/60"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Nome</span>
                    <input
                      value={spDraft.label}
                      onChange={e => setSpDraft({ ...spDraft, label: e.target.value })}
                      placeholder="Ex: Véspera de Natal"
                      className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
                    />
                  </label>
                </div>
                {spDraft.date && (
                  <p className="text-[11px] text-secondary/40">
                    Horário normal deste dia: {hours.days[strToDate(spDraft.date).getDay()].closed
                      ? 'fechado'
                      : `${minToHHMM(hours.days[strToDate(spDraft.date).getDay()].open)}–${minToHHMM(hours.days[strToDate(spDraft.date).getDay()].close)}`}
                  </p>
                )}
                <div className="flex rounded-xl border border-white/10 overflow-hidden w-fit">
                  <button
                    onClick={() => setSpDraft({ ...spDraft, closed: false })}
                    className={`px-4 py-2 text-xs font-semibold min-h-[38px] ${!spDraft.closed ? 'bg-primary text-black' : 'text-secondary/60 hover:bg-white/5'}`}
                  >
                    Aberto
                  </button>
                  <button
                    onClick={() => setSpDraft({ ...spDraft, closed: true })}
                    className={`px-4 py-2 text-xs font-semibold min-h-[38px] ${spDraft.closed ? 'bg-red-500/80 text-white' : 'text-secondary/60 hover:bg-white/5'}`}
                  >
                    Fechado todo o dia
                  </button>
                </div>
                {!spDraft.closed && (
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Abre às</span>
                      <input
                        type="time" step="900"
                        value={minToHHMM(spDraft.open)}
                        onChange={e => e.target.value && setSpDraft({ ...spDraft, open: hhmmToMin(e.target.value) })}
                        className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary/60"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Fecha às</span>
                      <input
                        type="time" step="900"
                        value={minToHHMM(spDraft.close)}
                        onChange={e => e.target.value && setSpDraft({ ...spDraft, close: hhmmToMin(e.target.value) })}
                        className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary/60"
                      />
                    </label>
                  </div>
                )}
                {!spDraft.closed && (
                  <BreakEditor day={spDraft} onChange={(key, br) => setSpDraft(sd => ({ ...sd, [key]: br }))} />
                )}
                <p className="text-[11px] text-secondary/35">Marcações já feitas para este dia não são canceladas automaticamente — confirma no Painel.</p>
                <div className="flex gap-2">
                  <button
                    onClick={addSpecial}
                    disabled={saving === 'special' || !spDraft.date}
                    className="px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-40 min-h-[42px] flex items-center gap-1.5"
                  >
                    {saving === 'special' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} {spDraft.editingId ? 'Guardar alterações' : 'Guardar dia'}
                  </button>
                  <button onClick={() => setSpDraft(null)} className="px-4 py-2.5 rounded-xl border border-white/15 text-secondary/60 text-xs hover:bg-white/5 min-h-[42px]">Cancelar</button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ── Payment: MbWay ── */}
        <section className="rise-in">
          <h2 className="flex items-center gap-2 font-display text-2xl text-secondary uppercase">
            <Smartphone className="w-5 h-5 text-primary" /> Pagamento MbWay
          </h2>
          <p className="text-secondary/40 text-xs mt-1">O número de telemóvel para onde os clientes fazem o pagamento via MbWay.</p>
          <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <label className="block">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Número MbWay</span>
              <input
                type="tel"
                value={mbway}
                onChange={e => setMbway(e.target.value)}
                placeholder="Ex: 912 345 678"
                className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
              />
            </label>
            <button
              onClick={saveMbway}
              disabled={saving === 'mbway'}
              className="mt-3 px-5 py-2.5 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 disabled:opacity-50 min-h-[44px] flex items-center gap-2"
            >
              {saving === 'mbway' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Guardar MbWay
            </button>
          </div>
        </section>

        {/* ── Contacts ── */}
        <section className="rise-in">
          <h2 className="flex items-center gap-2 font-display text-2xl text-secondary uppercase">
            <Phone className="w-5 h-5 text-primary" /> Contactos
          </h2>
          <p className="text-secondary/40 text-xs mt-1">Aparecem na zona de contactos, junto com o aviso de que não se marcam por mensagem.</p>
          <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
            <label className="block">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Telefone</span>
              <input
                type="tel"
                value={contact.phone}
                onChange={e => setContact({ ...contact, phone: e.target.value })}
                placeholder="Ex: 912 345 678"
                className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
              />
            </label>
            <label className="block">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Email</span>
              <input
                type="email"
                value={contact.email}
                onChange={e => setContact({ ...contact, email: e.target.value })}
                placeholder="Ex: barbearia@email.com"
                className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
              />
            </label>
            <label className="block">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Morada</span>
              <input
                value={contact.address}
                onChange={e => setContact({ ...contact, address: e.target.value })}
                placeholder="Ex: Rua X, nº Y, Cidade"
                className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
              />
            </label>

            {/* Payment methods */}
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Meios de pagamento</span>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {payMethods.map(m => (
                  <span key={m} className="inline-flex items-center gap-1 rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5 text-xs text-secondary/80">
                    {m}
                    <button onClick={() => removePaymentMethod(m)} className="text-secondary/40 hover:text-red-300"><Trash2 className="w-3 h-3" /></button>
                  </span>
                ))}
                {payMethods.length === 0 && <span className="text-xs text-secondary/35">Nenhum adicionado (ex: MbWay, dinheiro, multibanco).</span>}
              </div>
              <div className="flex gap-2">
                <input
                  value={newPay}
                  onChange={e => setNewPay(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addPaymentMethod() } }}
                  placeholder="Ex: MbWay, dinheiro, cartão…"
                  className="flex-1 rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
                />
                <button
                  onClick={addPaymentMethod}
                  className="px-3 py-2.5 rounded-xl border border-primary/40 text-primary text-xs font-bold hover:bg-primary/10 min-h-[42px] flex items-center gap-1"
                >
                  <Plus className="w-4 h-4" /> Adicionar
                </button>
              </div>
            </div>

            {/* Extra info */}
            <label className="block">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Informação adicional (opcional)</span>
              <textarea
                value={extraInfo}
                onChange={e => setExtraInfo(e.target.value)}
                rows={3}
                placeholder="Ex: encerra aos feriados, estacionamento gratuito…"
                className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60 resize-none"
              />
            </label>

            <button
              onClick={saveContacts}
              disabled={saving === 'contacts'}
              className="mt-1 px-5 py-2.5 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 disabled:opacity-50 min-h-[44px] flex items-center gap-2"
            >
              {saving === 'contacts' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Guardar
            </button>
          </div>
        </section>

        {/* ── Vacations ── */}
        <section className="rise-in">
          <h2 className="flex items-center gap-2 font-display text-2xl text-secondary uppercase">
            <CalendarOff className="w-5 h-5 text-primary" /> Férias
          </h2>
          <p className="text-secondary/40 text-xs mt-1">Marca os períodos em que a barbearia está fechada — esses dias ficam bloqueados no calendário de marcações.</p>
          <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
            {(shop.vacations || []).length === 0 ? (
              <p className="text-sm text-secondary/40">Sem férias definidas.</p>
            ) : (
              <div className="space-y-2">
                {[...shop.vacations].sort((a, b) => String(a.start).localeCompare(String(b.start))).map(v => (
                  <div key={v.id} className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-secondary truncate">{v.label}</div>
                      <div className="text-[11px] text-secondary/45">{v.start} → {v.end}</div>
                    </div>
                    <button
                      onClick={() => removeVacation(v.id)}
                      disabled={saving === 'vacations'}
                      className="shrink-0 w-8 h-8 rounded-lg border border-red-500/40 text-red-300 flex items-center justify-center hover:bg-red-500/15 disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {!vacDraft ? (
              <button onClick={() => setVacDraft({ label: '', start: '', end: '' })} className="text-sm text-secondary/60 hover:text-primary transition-colors flex items-center gap-1.5">
                <Plus className="w-4 h-4" /> Adicionar período de férias
              </button>
            ) : (
              <div className="space-y-3 rounded-xl border border-dashed border-primary/30 p-3">
                <input
                  value={vacDraft.label}
                  onChange={e => setVacDraft({ ...vacDraft, label: e.target.value })}
                  placeholder="Motivo (ex: Férias de verão)"
                  className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
                />
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Início</span>
                    <input
                      type="date"
                      value={vacDraft.start}
                      onChange={e => setVacDraft({ ...vacDraft, start: e.target.value })}
                      className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary/60"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Fim</span>
                    <input
                      type="date"
                      value={vacDraft.end}
                      onChange={e => setVacDraft({ ...vacDraft, end: e.target.value })}
                      className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary/60"
                    />
                  </label>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={addVacation}
                    disabled={saving === 'vacations' || !vacDraft.start || !vacDraft.end}
                    className="px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-40 min-h-[42px] flex items-center gap-1.5"
                  >
                    {saving === 'vacations' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />} Adicionar
                  </button>
                  <button onClick={() => setVacDraft(null)} className="px-4 py-2.5 rounded-xl border border-white/15 text-secondary/60 text-xs hover:bg-white/5 min-h-[42px]">Cancelar</button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

// Lunch / dinner break controls — only shown when the day's hours cross that
// window. Breaks come pre-set (13:00–14:00 / 20:00–21:00) and ON by default.
function BreakEditor({ day, onChange }) {
  const rows = ['lunch', 'dinner'].map(key => {
    const br = normBreak(day[key], key)
    const relevant = breakApplies(day.open, day.close, br) || breakApplies(day.open, day.close, { ...DEFAULT_BREAKS[key] })
    return { key, br, relevant }
  }).filter(r => r.relevant)

  if (rows.length === 0) return null

  return (
    <div className="mt-2.5 space-y-2">
      {rows.map(({ key, br }) => {
        const Icon = key === 'lunch' ? Coffee : UtensilsCrossed
        return (
          <div key={key} className={`rounded-lg border px-2.5 py-2 ${br.enabled ? 'border-sky-400/30 bg-sky-500/[0.06]' : 'border-white/10 bg-black/20'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${br.enabled ? 'text-sky-200' : 'text-secondary/40'}`}>
                <Icon className="w-3.5 h-3.5" /> Hora de {BREAK_LABELS[key].toLowerCase()}
              </span>
              <button
                onClick={() => onChange(key, { ...br, enabled: !br.enabled })}
                className={`px-2.5 py-1 rounded-md text-[10px] font-bold border min-h-[30px] ${br.enabled ? 'bg-sky-500/20 border-sky-400/50 text-sky-200' : 'border-white/15 text-secondary/50 hover:bg-white/5'}`}
              >
                {br.enabled ? 'Bloqueada' : 'Sem pausa'}
              </button>
            </div>
            {br.enabled && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-sky-200/60 mb-1">Das</span>
                  <input
                    type="time" step="900"
                    value={minToHHMM(br.start)}
                    onChange={e => e.target.value && onChange(key, { ...br, start: hhmmToMin(e.target.value) })}
                    className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs text-secondary focus:outline-none focus:border-sky-400/60"
                  />
                </label>
                <label className="block">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-sky-200/60 mb-1">Às</span>
                  <input
                    type="time" step="900"
                    value={minToHHMM(br.end)}
                    onChange={e => e.target.value && onChange(key, { ...br, end: hhmmToMin(e.target.value) })}
                    className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs text-secondary focus:outline-none focus:border-sky-400/60"
                  />
                </label>
              </div>
            )}
            {br.enabled && br.end <= br.start && (
              <p className="mt-1 text-[10px] text-red-300">A hora de fim tem de ser depois do início.</p>
            )}
          </div>
        )
      })}
    </div>
  )
}
