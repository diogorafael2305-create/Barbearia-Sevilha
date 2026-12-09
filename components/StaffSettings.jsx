import { useState } from 'react'
import { Check, Coffee, Crown, Loader2, Mail, Pencil, Phone, Plus, Trash2, UserRound, Users, UtensilsCrossed } from 'lucide-react'
import { useServices, useShopHours, useIsOwner, saveShopConfig } from '../hooks/useShopData'
import { activeBreaks, BREAK_LABELS, formatDayLabel, hhmmToMin, minToHHMM, normBreak, strToDate } from '../utils/time'

const WEEKDAY_NAMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

// Staff / barbers roster — each professional can have their own weekly schedule,
// their own email (to receive their bookings), a phone (shown in the contacts),
// and the list of services they perform. Used for the "choose your professional"
// step in the booking flow.
export default function StaffSettings({ onMsg }) {
  const { hours, shop } = useShopHours()
  const { services } = useServices()
  const isOwner = useIsOwner()
  const staff = shop.staff || []
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(null) // { id?, name, email, phone, serviceIds, ownHours, days[], specialDays[] }
  const [spDraft, setSpDraft] = useState(null) // { date, label, closed, open, close }

  async function persist(next, msg) {
    setSaving(true)
    try {
      await saveShopConfig({ staff: next })
      if (onMsg) onMsg(msg)
    } catch {
      if (onMsg) onMsg('Não foi possível guardar a equipa.')
    }
    setSaving(false)
  }

  function startNew() {
    setSpDraft(null)
    setEditing({ id: null, name: '', email: '', phone: '', serviceIds: [], ownHours: false, specialDays: [], days: hours.days.map(d => ({ ...d })) })
  }

  function startEdit(s) {
    const own = Array.isArray(s.days) && s.days.length === 7
    setSpDraft(null)
    setEditing({
      id: s.id,
      name: s.name,
      email: s.email || '',
      phone: s.phone || '',
      serviceIds: Array.isArray(s.serviceIds) ? s.serviceIds : [],
      ownHours: own,
      specialDays: Array.isArray(s.specialDays) ? s.specialDays.filter(sp => sp?.id && sp?.date) : [],
      days: (own ? s.days : hours.days).map(d => ({ ...d, lunch: normBreak(d.lunch, 'lunch'), dinner: normBreak(d.dinner, 'dinner') })),
    })
  }

  function toggleService(id) {
    setEditing(e => ({
      ...e,
      serviceIds: e.serviceIds.includes(id) ? e.serviceIds.filter(x => x !== id) : [...e.serviceIds, id],
    }))
  }

  function save() {
    if (!editing.name.trim()) { if (onMsg) onMsg('Escreve o nome do profissional.'); return }
    const existing = editing.id ? staff.find(x => x.id === editing.id) : null
    const entry = {
      id: editing.id || `st${Date.now()}`,
      name: editing.name.trim(),
      active: existing ? existing.active !== false : true,
      email: editing.email.trim(),
      phone: editing.phone.trim(),
      serviceIds: editing.serviceIds,
      // Keep the head-barber (chefe) and any other flags when editing, so
      // editing a professional's details never silently drops their role.
      ...(existing?.chefe ? { chefe: true } : {}),
      ...(existing?.bookingUntil ? { bookingUntil: existing.bookingUntil } : {}),
    }
    if (editing.ownHours) {
      entry.days = editing.days.map(d => ({ open: d.open, close: d.close, closed: !!d.closed, lunch: normBreak(d.lunch, 'lunch'), dinner: normBreak(d.dinner, 'dinner') }))
    }
    const sp = (editing.specialDays || []).filter(s => s?.id && s?.date)
    if (sp.length) entry.specialDays = sp
    const next = editing.id ? staff.map(s => (s.id === editing.id ? entry : s)) : [...staff, entry]
    persist(next, `"${entry.name}" ${editing.id ? 'atualizado' : 'adicionado à equipa'}.`)
    setEditing(null)
  }

  function remove(s) { persist(staff.filter(x => x.id !== s.id), `"${s.name}" removido da equipa.`) }
  // Owner-only: mark one or several head barbers (chefes). Each one sees every
  // booking and can edit settings. Toggling is independent, so several people
  // can share the role (ex: the owner + his girlfriend).
  function toggleChefe(s) {
    const making = !s.chefe
    const next = staff.map(x => (x.id === s.id ? { ...x, chefe: making } : x))
    persist(next, making ? `"${s.name}" é agora chefe — vê todas as marcações e pode editar.` : `Cargo de chefe removido de "${s.name}".`)
  }
  function toggleActive(s) {
    const next = staff.map(x => (x.id === s.id ? { ...x, active: x.active === false } : x))
    const active = next.find(x => x.id === s.id)?.active !== false
    persist(next, `"${s.name}" ${active ? 'reativado' : 'desativado'}.`)
  }

  function setDay(dow, patch) {
    setEditing(e => ({ ...e, days: e.days.map((d, i) => (i === dow ? { ...d, ...patch } : d)) }))
  }

  // Per-barber special days (a day off, a holiday, different hours on one date).
  function startSpecial() {
    setSpDraft({ date: '', label: '', closed: false, open: 9 * 60, close: 19 * 60 })
  }
  function pickSpecialDate(date) {
    if (!date) { setSpDraft(d => ({ ...d, date })); return }
    const day = editing.days[strToDate(date).getDay()]
    setSpDraft(d => ({ ...d, date, open: day.open, close: day.close, closed: !!day.closed }))
  }
  function editSpecial(sp) {
    setSpDraft({
      date: sp.date, label: sp.label || '', closed: !!sp.closed,
      open: typeof sp.open === 'number' ? sp.open : 9 * 60,
      close: typeof sp.close === 'number' ? sp.close : 19 * 60,
      editingId: sp.id,
    })
  }
  function addSpecial() {
    if (!spDraft?.date) return
    if (!spDraft.closed && spDraft.close <= spDraft.open) { if (onMsg) onMsg('A hora de fecho tem de ser depois da abertura.'); return }
    const entry = {
      id: spDraft.editingId || `s${Date.now()}`,
      date: spDraft.date,
      label: spDraft.label?.trim() || 'Horário especial',
      closed: !!spDraft.closed,
      open: spDraft.open,
      close: spDraft.close,
    }
    const next = [...(editing.specialDays || []).filter(s => s.date !== entry.date && s.id !== entry.id), entry]
    setEditing(e => ({ ...e, specialDays: next }))
    setSpDraft(null)
  }
  function removeSpecial(id) {
    setEditing(e => ({ ...e, specialDays: (e.specialDays || []).filter(s => s.id !== id) }))
  }

  const serviceCount = (s) => {
    const ids = Array.isArray(s.serviceIds) ? s.serviceIds : []
    return ids.length === 0 ? 'todos os serviços' : `${ids.length} serviço(s)`
  }

  return (
    <section className="rise-in">
      <h2 className="flex items-center gap-2 font-display text-2xl text-secondary uppercase">
        <Users className="w-5 h-5 text-primary" /> Equipa / profissionais
      </h2>
      <p className="text-secondary/40 text-xs mt-1">
        Adiciona profissionais (ex: tu e quem faz as sobrancelhas). Cada um pode ter o seu próprio horário (semanal e dias especiais), o seu email (para receber as marcações dele), os serviços que faz e o contacto que aparece aos clientes. O email é também o que liga o profissional à conta: ao entrar com esse email, vê só as marcações dele. Marca um ou mais como <strong className="text-primary">chefe</strong> para verem todas as marcações e poderem editar as configurações.
      </p>

      <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
        {staff.length === 0 ? (
          <p className="text-sm text-secondary/40">Sem profissionais — os clientes marcam com "Barbeiro" (horário da barbearia).</p>
        ) : (
          <div className="space-y-2">
            {staff.map(s => (
              <div key={s.id} className={`rounded-xl border px-3 py-2.5 flex items-center gap-3 ${s.active === false ? 'border-white/5 bg-white/[0.01] opacity-50' : 'border-white/10 bg-white/[0.02]'}`}>
                <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                  <UserRound className="w-4 h-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-secondary truncate flex items-center gap-1.5">
                    {s.name}
                    {s.chefe && <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-primary/20 border border-primary/50 text-primary text-[9px] font-bold px-1.5 py-0.5 uppercase"><Crown className="w-2.5 h-2.5" /> Chefe</span>}
                  </div>
                  <div className="text-[11px] text-secondary/45 truncate">
                    {Array.isArray(s.days) && s.days.length === 7 ? 'Horário próprio' : 'Horário da barbearia'} · {serviceCount(s)}
                  </div>
                  {(s.email || s.phone) && (
                    <div className="text-[11px] text-secondary/45 truncate">
                      {s.email && <span className="inline-flex items-center gap-1"><Mail className="w-3 h-3" /> {s.email}</span>}
                      {s.email && s.phone && ' · '}
                      {s.phone && <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" /> {s.phone}</span>}
                    </div>
                  )}
                </div>
                {isOwner && (
                  <button
                    onClick={() => toggleChefe(s)}
                    disabled={saving}
                    title={s.chefe ? 'Retirar o cargo de chefe' : 'Tornar chefe (vê todas as marcações e pode editar)'}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold hover:bg-white/5 min-h-[32px] flex items-center gap-1 ${s.chefe ? 'border-primary bg-primary/15 text-primary' : 'border-white/15 text-secondary/60'}`}
                  >
                    <Crown className="w-3 h-3" /> {s.chefe ? 'Chefe' : 'Chefe?'}
                  </button>
                )}
                <button
                  onClick={() => startEdit(s)}
                  className="px-2.5 py-1.5 rounded-lg border border-white/15 text-secondary/60 text-[11px] font-semibold hover:bg-white/5 min-h-[32px]"
                >
                  Editar
                </button>
                <button
                  onClick={() => toggleActive(s)}
                  className="px-2.5 py-1.5 rounded-lg border border-white/15 text-secondary/60 text-[11px] font-semibold hover:bg-white/5 min-h-[32px]"
                >
                  {s.active === false ? 'Ativar' : 'Desativar'}
                </button>
                <button
                  onClick={() => remove(s)}
                  disabled={saving}
                  title="Remover"
                  className="w-8 h-8 rounded-lg border border-red-500/40 text-red-300 flex items-center justify-center hover:bg-red-500/15 disabled:opacity-50 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {!editing ? (
          <button onClick={startNew} className="text-sm text-secondary/60 hover:text-primary transition-colors flex items-center gap-1.5 min-h-[40px]">
            <Plus className="w-4 h-4" /> Adicionar profissional
          </button>
        ) : (
          <div className="space-y-3 rounded-xl border border-dashed border-primary/30 p-3">
            <label className="block">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Nome</span>
              <input
                value={editing.name}
                onChange={e => setEditing({ ...editing, name: e.target.value })}
                placeholder="Ex: Maria (sobrancelhas)"
                className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Email (login + recebe as marcações)</span>
                <input
                  type="email"
                  value={editing.email}
                  onChange={e => setEditing({ ...editing, email: e.target.value })}
                  placeholder="Ex: maria@email.com"
                  className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Telefone (aparece aos clientes)</span>
                <input
                  type="tel"
                  value={editing.phone}
                  onChange={e => setEditing({ ...editing, phone: e.target.value })}
                  placeholder="Ex: 912 345 678"
                  className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
                />
              </label>
            </div>

            {/* Services this professional performs */}
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1.5">Serviços que faz</span>
              {services.length === 0 ? (
                <p className="text-xs text-secondary/40">Sem serviços definidos.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {services.map(s => {
                    const on = editing.serviceIds.includes(s.id)
                    return (
                      <button
                        key={s.id}
                        onClick={() => toggleService(s.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors min-h-[32px] ${on ? 'border-primary bg-primary/15 text-primary' : 'border-white/10 text-secondary/60 hover:bg-white/5'}`}
                      >
                        {s.name}
                      </button>
                    )
                  })}
                </div>
              )}
              <p className="text-[11px] text-secondary/40 mt-1.5">
                {editing.serviceIds.length === 0 ? 'Sem seleção = faz todos os serviços.' : `${editing.serviceIds.length} serviço(s) selecionado(s).`}
              </p>
            </div>

            <div className="flex rounded-xl border border-white/10 overflow-hidden w-fit">
              <button
                onClick={() => setEditing({ ...editing, ownHours: false })}
                className={`px-3 py-2 text-xs font-semibold min-h-[36px] ${!editing.ownHours ? 'bg-primary text-black' : 'text-secondary/60 hover:bg-white/5'}`}
              >
                Horário da barbearia
              </button>
              <button
                onClick={() => setEditing({ ...editing, ownHours: true })}
                className={`px-3 py-2 text-xs font-semibold min-h-[36px] ${editing.ownHours ? 'bg-primary text-black' : 'text-secondary/60 hover:bg-white/5'}`}
              >
                Horário próprio
              </button>
            </div>

            {editing.ownHours && (
              <div className="space-y-2">
                {WEEKDAY_NAMES.map((name, dow) => {
                  const d = editing.days[dow]
                  return (
                    <div key={dow} className={`rounded-lg border p-2.5 ${d.closed ? 'border-red-500/30 bg-red-500/5' : 'border-white/10 bg-white/[0.02]'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-xs text-secondary w-20 shrink-0">{name}</span>
                        <button
                          onClick={() => setDay(dow, { closed: !d.closed })}
                          className={`px-2.5 py-1 rounded-md text-[10px] font-bold border min-h-[30px] ${d.closed ? 'bg-red-500/20 border-red-500/50 text-red-300' : 'border-primary/40 text-primary hover:bg-primary/10'}`}
                        >
                          {d.closed ? 'Fechado' : 'Aberto'}
                        </button>
                      </div>
                      {!d.closed && (
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <label className="block">
                            <span className="block text-[9px] font-bold uppercase tracking-wider text-primary/70 mb-1">Abre</span>
                            <input
                              type="time" step="900"
                              value={minToHHMM(d.open)}
                              onChange={e => e.target.value && setDay(dow, { open: hhmmToMin(e.target.value) })}
                              className="w-full rounded-lg bg-black/40 border border-white/10 px-2 py-1.5 text-xs text-secondary focus:outline-none focus:border-primary/60"
                            />
                          </label>
                          <label className="block">
                            <span className="block text-[9px] font-bold uppercase tracking-wider text-primary/70 mb-1">Fecha</span>
                            <input
                              type="time" step="900"
                              value={minToHHMM(d.close)}
                              onChange={e => e.target.value && setDay(dow, { close: hhmmToMin(e.target.value) })}
                              className="w-full rounded-lg bg-black/40 border border-white/10 px-2 py-1.5 text-xs text-secondary focus:outline-none focus:border-primary/60"
                            />
                          </label>
                        </div>
                      )}
                      {!d.closed && (
                        <StaffBreakEditor day={d} onChange={br => setDay(dow, br)} />
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {/* Per-barber special days */}
            <div className="pt-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-primary mb-1">Horários especiais (deste profissional)</span>
              <p className="text-[11px] text-secondary/40 mb-2">Dias em que este profissional tem outro horário ou folga — sobrepõem-se ao horário da barbearia nesses dias.</p>
              {(editing.specialDays || []).length > 0 && (
                <div className="space-y-1.5">
                  {editing.specialDays.map(sp => (
                    <div key={sp.id} className="rounded-lg border border-primary/25 bg-primary/[0.04] px-2.5 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-secondary truncate">{sp.label}</div>
                        <div className="text-[10px] text-secondary/50">{formatDayLabel(sp.date)} · {sp.closed ? <span className="text-red-300">Fechado</span> : `${minToHHMM(sp.open)}–${minToHHMM(sp.close)}`}</div>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button onClick={() => editSpecial(sp)} aria-label="Editar" className={`w-7 h-7 rounded-md border flex items-center justify-center ${spDraft?.editingId === sp.id ? 'border-primary bg-primary/15 text-primary' : 'border-white/15 text-secondary/70 hover:bg-white/5'}`}><Pencil className="w-3.5 h-3.5" /></button>
                        <button onClick={() => removeSpecial(sp.id)} aria-label="Remover" className="w-7 h-7 rounded-md border border-red-500/40 text-red-300 flex items-center justify-center hover:bg-red-500/15"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {!spDraft ? (
                <button onClick={startSpecial} className="mt-2 text-xs text-secondary/60 hover:text-primary flex items-center gap-1.5 min-h-[32px]">
                  <Plus className="w-3.5 h-3.5" /> Adicionar dia especial
                </button>
              ) : (
                <div className="mt-2 space-y-2.5 rounded-lg border border-dashed border-primary/30 p-2.5">
                  {spDraft.editingId && (
                    <div className="text-[10px] font-bold uppercase tracking-wider text-primary flex items-center gap-1.5"><Pencil className="w-3 h-3" /> A editar dia especial</div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="block">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-primary/70 mb-1">Dia</span>
                      <input
                        type="date"
                        value={spDraft.date}
                        onChange={e => pickSpecialDate(e.target.value)}
                        className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-2 text-xs text-secondary focus:outline-none focus:border-primary/60"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-primary/70 mb-1">Nome</span>
                      <input
                        value={spDraft.label}
                        onChange={e => setSpDraft({ ...spDraft, label: e.target.value })}
                        placeholder="Ex: Folga"
                        className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-2 text-xs text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
                      />
                    </label>
                  </div>
                  <div className="flex rounded-lg border border-white/10 overflow-hidden w-fit">
                    <button onClick={() => setSpDraft({ ...spDraft, closed: false })} className={`px-3 py-1.5 text-[11px] font-semibold min-h-[32px] ${!spDraft.closed ? 'bg-primary text-black' : 'text-secondary/60 hover:bg-white/5'}`}>Aberto</button>
                    <button onClick={() => setSpDraft({ ...spDraft, closed: true })} className={`px-3 py-1.5 text-[11px] font-semibold min-h-[32px] ${spDraft.closed ? 'bg-red-500/80 text-white' : 'text-secondary/60 hover:bg-white/5'}`}>Fechado</button>
                  </div>
                  {!spDraft.closed && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block">
                        <span className="block text-[9px] font-bold uppercase tracking-wider text-primary/70 mb-1">Abre às</span>
                        <input type="time" step="900" value={minToHHMM(spDraft.open)} onChange={e => e.target.value && setSpDraft({ ...spDraft, open: hhmmToMin(e.target.value) })} className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-2 text-xs text-secondary focus:outline-none focus:border-primary/60" />
                      </label>
                      <label className="block">
                        <span className="block text-[9px] font-bold uppercase tracking-wider text-primary/70 mb-1">Fecha às</span>
                        <input type="time" step="900" value={minToHHMM(spDraft.close)} onChange={e => e.target.value && setSpDraft({ ...spDraft, close: hhmmToMin(e.target.value) })} className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-2 text-xs text-secondary focus:outline-none focus:border-primary/60" />
                      </label>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button onClick={addSpecial} disabled={!spDraft.date} className="px-3 py-2 rounded-lg bg-primary text-black text-[11px] font-bold hover:bg-primary/90 disabled:opacity-40 min-h-[34px] flex items-center gap-1.5"><Check className="w-3.5 h-3.5" /> {spDraft.editingId ? 'Aplicar' : 'Adicionar'}</button>
                    <button onClick={() => setSpDraft(null)} className="px-3 py-2 rounded-lg border border-white/15 text-secondary/60 text-[11px] hover:bg-white/5 min-h-[34px]">Cancelar</button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <button
                onClick={save}
                disabled={saving || !editing.name.trim()}
                className="px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-40 min-h-[42px] flex items-center gap-1.5"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Guardar
              </button>
              <button onClick={() => { setEditing(null); setSpDraft(null) }} className="px-4 py-2.5 rounded-xl border border-white/15 text-secondary/60 text-xs hover:bg-white/5 min-h-[42px]">Cancelar</button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

// Compact meal-break editor for a staff member's own schedule.
function StaffBreakEditor({ day, onChange }) {
  const rows = ['lunch', 'dinner'].map(key => {
    const br = normBreak(day[key], key)
    return { key, br }
  }).filter(({ key, br }) => {
    const applies = br.end > br.start && day.open < br.end && day.close > br.start
    return applies || (key === 'lunch' && day.close > 13 * 60) || (key === 'dinner' && day.close > 20 * 60)
  })

  if (rows.length === 0) return null

  return (
    <div className="mt-2 space-y-1.5">
      {rows.map(({ key, br }) => {
        const Icon = key === 'lunch' ? Coffee : UtensilsCrossed
        return (
          <div key={key} className={`rounded-lg border px-2 py-1.5 ${br.enabled ? 'border-sky-400/30 bg-sky-500/[0.06]' : 'border-white/10 bg-black/20'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[10px] font-semibold flex items-center gap-1 ${br.enabled ? 'text-sky-200' : 'text-secondary/40'}`}>
                <Icon className="w-3 h-3" /> {BREAK_LABELS[key]}
              </span>
              <button
                onClick={() => onChange({ [key]: { ...br, enabled: !br.enabled } })}
                className={`px-2 py-0.5 rounded text-[9px] font-bold border min-h-[26px] ${br.enabled ? 'bg-sky-500/20 border-sky-400/50 text-sky-200' : 'border-white/15 text-secondary/50'}`}
              >
                {br.enabled ? 'Bloqueada' : 'Sem pausa'}
              </button>
            </div>
            {br.enabled && (
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <input
                  type="time" step="900"
                  value={minToHHMM(br.start)}
                  onChange={e => e.target.value && onChange({ [key]: { ...br, start: hhmmToMin(e.target.value) } })}
                  className="w-full rounded bg-black/40 border border-white/10 px-2 py-1 text-[11px] text-secondary focus:outline-none focus:border-sky-400/60"
                />
                <input
                  type="time" step="900"
                  value={minToHHMM(br.end)}
                  onChange={e => e.target.value && onChange({ [key]: { ...br, end: hhmmToMin(e.target.value) } })}
                  className="w-full rounded bg-black/40 border border-white/10 px-2 py-1 text-[11px] text-secondary focus:outline-none focus:border-sky-400/60"
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
