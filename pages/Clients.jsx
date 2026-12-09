import { useMemo, useState } from 'react'
import {
  AlertTriangle, Ban, Cake, CalendarDays, Check, ChevronDown, Copy, Loader2, Lock, Mail, MessageCircle,
  Phone, RotateCcw, Search, Trash2, Unlock, Users, X,
} from 'lucide-react'
import { db } from '../lib/db'
import { share } from '../lib/share'
import { useBookings, useClients } from '../hooks/useShopData'
import { dateToStr, formatDayLabel } from '../utils/time'

function digitsOnly(s) { return String(s || '').replace(/\D/g, '') }

function matchesBooking(b, c) {
  if (c.userId && b.clientUserId === c.userId) return true
  const be = String(b.clientEmail || '').toLowerCase().trim()
  const ce = String(c.email || '').toLowerCase().trim()
  if (be && ce && be === ce) return true
  const bp = digitsOnly(b.clientPhone)
  const cp = digitsOnly(c.phone)
  if (bp && cp && bp === cp) return true
  return false
}

function fmtBirth(d) {
  if (!d) return ''
  const [y, m, day] = String(d).split('-')
  if (!y || !m || !day) return String(d)
  return `${day}/${m}/${y}`
}

function clientSummary(c) {
  const parts = [c.name].filter(Boolean)
  if (c.phone) parts.push(c.phone)
  if (c.email) parts.push(c.email)
  if (c.birthDate) parts.push(`nasc. ${fmtBirth(c.birthDate)}`)
  return parts.join(' · ')
}

export default function Clients() {
  const { clients, loading } = useClients()
  const { bookings } = useBookings()
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(null)
  const [copiedId, setCopiedId] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [confirm, setConfirm] = useState(null) // { id, type: 'reset' | 'delete' }

  const today = dateToStr(new Date())

  // Enrich each roster client with their visit history from bookings.
  const enriched = useMemo(() => {
    return (clients || []).map(c => {
      const rows = (bookings || []).filter(b => matchesBooking(b, c))
      const attended = rows.filter(b => b.status !== 'cancelled' && b.date < today)
      const upcoming = rows.filter(b => b.status !== 'cancelled' && b.date >= today)
      const cancelled = rows.filter(b => b.status === 'cancelled')
      const serviceCounts = {}
      for (const b of attended) {
        const k = b.serviceName || 'Serviço'
        serviceCounts[k] = (serviceCounts[k] || 0) + 1
      }
      const services = Object.entries(serviceCounts).sort((a, b) => b[1] - a[1])
      const pastDates = attended.map(b => b.date).sort().reverse()
      return {
        ...c,
        attendedCount: attended.length,
        upcomingCount: upcoming.length,
        cancelledCount: cancelled.length,
        services,
        pastDates,
      }
    })
  }, [clients, bookings, today])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return enriched
    return enriched.filter(c =>
      [c.name, c.email, c.phone].some(v => String(v || '').toLowerCase().includes(q))
    )
  }, [enriched, query])

  async function copyInfo(c) {
    await share.copy(clientSummary(c))
    setCopiedId(c.id)
    setTimeout(() => setCopiedId(null), 1800)
  }

  async function toggleBlock(c) {
    setBusyId(c.id)
    try { await db.updateShared('clients', c.id, { blocked: !c.blocked }) } catch { /* ignore */ }
    setBusyId(null)
  }

  // Delete every booking (past, upcoming and cancelled) tied to this client,
  // freeing any held slots — used by both "reset" (history only) and "delete".
  async function deleteClientBookings(c) {
    const rows = (bookings || []).filter(b => matchesBooking(b, c))
    for (const b of rows) {
      await db.deleteShared('bookings', b.id).catch(() => {})
      if (b.holdId) await db.deleteShared('holds', b.holdId).catch(() => {})
    }
  }

  async function resetClient(c) {
    setBusyId(c.id)
    try { await deleteClientBookings(c) } catch { /* ignore */ }
    setBusyId(null)
    setConfirm(null)
  }

  async function deleteClient(c) {
    setBusyId(c.id)
    try {
      await deleteClientBookings(c)
      await db.deleteShared('clients', c.id).catch(() => {})
    } catch { /* ignore */ }
    setBusyId(null)
    setConfirm(null)
  }

  return (
    <div className="h-full overflow-y-auto px-4 md:px-8 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-10">
      <div className="max-w-3xl mx-auto w-full pt-6 md:pt-10">
        <div className="rise-in">
          <h1 className="font-display text-4xl text-secondary">Clientes</h1>
          <p className="text-secondary/45 text-xs mt-1 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-primary" /> {enriched.length} cliente{enriched.length === 1 ? '' : 's'} registado{enriched.length === 1 ? '' : 's'}
          </p>
        </div>

        {/* Search */}
        <div className="mt-5 relative rise-in">
          <Search className="w-4 h-4 text-secondary/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Procurar por nome, telefone ou email…"
            className="w-full rounded-xl bg-black/40 border border-white/10 pl-10 pr-4 py-3 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60"
          />
        </div>

        {loading ? (
          <div className="mt-8 text-sm text-secondary/40 flex items-center gap-2">
            <span className="w-4 h-4 rounded-full border-2 border-secondary/20 border-t-primary animate-spin" /> A carregar clientes…
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-dashed border-white/15 p-8 text-center">
            <p className="text-sm text-secondary/45">
              {query ? 'Nenhum cliente corresponde à pesquisa.' : 'Ainda não há clientes registados.'}
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {filtered.map(c => {
              const open = expanded === c.id
              const isCopied = copiedId === c.id
              const isBusy = busyId === c.id
              return (
                <div key={c.id} className={`rounded-2xl border ${c.blocked ? 'border-red-500/30 bg-red-500/[0.04]' : 'border-white/10 bg-white/[0.03]'}`}>
                  {/* Header row */}
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <button onClick={() => setExpanded(open ? null : c.id)} className="flex-1 text-left min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-secondary truncate">{c.name || 'Sem nome'}</span>
                          {c.blocked && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-red-500/20 border border-red-500/40 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                              <Ban className="w-3 h-3" /> Bloqueado
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-secondary/50 mt-0.5 truncate">
                          {c.phone && <span className="mr-2">{c.phone}</span>}
                          {c.email && <span className="break-all">{c.email}</span>}
                        </div>
                        <div className="mt-2 flex items-center gap-3 text-[11px] text-secondary/45">
                          <span className="inline-flex items-center gap-1"><CalendarDays className="w-3 h-3" /> {c.attendedCount} atendimento{c.attendedCount === 1 ? '' : 's'}</span>
                          {c.cancelledCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-red-300/70"><X className="w-3 h-3" /> {c.cancelledCount} cancelamento{c.cancelledCount === 1 ? '' : 's'}</span>
                          )}
                        </div>
                      </button>
                      <ChevronDown className={`w-4 h-4 text-secondary/40 shrink-0 mt-1 transition-transform ${open ? 'rotate-180' : ''}`} />
                    </div>

                    {/* Actions */}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        onClick={() => copyInfo(c)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-black text-xs font-bold hover:bg-primary/90 transition-colors min-h-[38px]"
                      >
                        {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {isCopied ? 'Copiado' : 'Copiar info'}
                      </button>
                      {c.phone && (
                        <button
                          onClick={() => share.whatsapp(c.phone)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 text-secondary/70 text-xs font-semibold hover:bg-white/5 transition-colors min-h-[38px]"
                        >
                          <MessageCircle className="w-3.5 h-3.5" /> Mensagem
                        </button>
                      )}
                      <button
                        onClick={() => toggleBlock(c)}
                        disabled={isBusy}
                        className={`ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors min-h-[38px] disabled:opacity-50 ${
                          c.blocked
                            ? 'border-green-500/40 text-green-300 hover:bg-green-500/10'
                            : 'border-red-500/40 text-red-300 hover:bg-red-500/10'
                        }`}
                      >
                        {c.blocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                        {c.blocked ? 'Desbloquear' : 'Bloquear'}
                      </button>
                    </div>
                  </div>

                  {/* Expanded detail */}
                  {open && (
                    <div className="px-4 pb-4 border-t border-white/5 pt-3 space-y-4">
                      {/* Personal info */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm">
                        {c.phone && <InfoCell icon={Phone} label="Telefone" value={c.phone} />}
                        {c.email && <InfoCell icon={Mail} label="Email" value={c.email} />}
                        {c.birthDate && <InfoCell icon={Cake} label="Nascimento" value={fmtBirth(c.birthDate)} />}
                      </div>

                      {/* Services */}
                      {c.services.length > 0 && (
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-primary mb-1.5">Serviços realizados</div>
                          <div className="flex flex-wrap gap-1.5">
                            {c.services.map(([name, n]) => (
                              <span key={name} className="rounded-md bg-white/5 border border-white/10 px-2 py-1 text-[11px] text-secondary/70">
                                {name} <span className="text-primary font-semibold">×{n}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Past dates */}
                      {c.pastDates.length > 0 && (
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-primary mb-1.5">Datas de marcações passadas</div>
                          <div className="flex flex-wrap gap-1.5">
                            {c.pastDates.slice(0, 12).map(d => (
                              <span key={d} className="rounded-md bg-white/5 border border-white/10 px-2 py-1 text-[11px] text-secondary/70">
                                {formatDayLabel(d)}
                              </span>
                            ))}
                            {c.pastDates.length > 12 && (
                              <span className="px-2 py-1 text-[11px] text-secondary/40">+{c.pastDates.length - 12} mais</span>
                            )}
                          </div>
                        </div>
                      )}

                      {c.upcomingCount > 0 && (
                        <div className="text-[11px] text-secondary/45">
                          {c.upcomingCount} marcação{c.upcomingCount === 1 ? '' : 'ões'} futura{c.upcomingCount === 1 ? '' : 's'}
                        </div>
                      )}

                      {/* Danger zone: reset history / delete client */}
                      <div className="pt-3 border-t border-white/5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-secondary/35 mb-2">Gestão</div>
                        {confirm?.id === c.id ? (
                          <div className={`rounded-xl border p-3 ${confirm.type === 'delete' ? 'border-red-500/50 bg-red-500/10' : 'border-amber-500/40 bg-amber-500/[0.07]'}`}>
                            <p className="text-xs flex items-start gap-1.5 text-secondary/80">
                              <AlertTriangle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                              {confirm.type === 'delete'
                                ? 'Apagar este cliente e todo o seu histórico? Esta ação não pode ser desfeita.'
                                : 'Repor este cliente — apagar todas as marcações e cancelamentos (o nome e contacto ficam)?'}
                            </p>
                            <div className="mt-2.5 flex gap-2">
                              <button
                                onClick={() => (confirm.type === 'delete' ? deleteClient(c) : resetClient(c))}
                                disabled={busyId === c.id}
                                className={`flex-1 px-3 py-2 rounded-lg text-xs font-bold min-h-[38px] flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                                  confirm.type === 'delete'
                                    ? 'bg-red-500/25 border border-red-500/50 text-red-200 hover:bg-red-500/35'
                                    : 'bg-primary text-black hover:bg-primary/90'
                                }`}
                              >
                                {busyId === c.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                Sim, {confirm.type === 'delete' ? 'apagar' : 'repor'}
                              </button>
                              <button
                                onClick={() => setConfirm(null)}
                                disabled={busyId === c.id}
                                className="flex-1 px-3 py-2 rounded-lg border border-white/15 text-secondary/70 text-xs font-semibold hover:bg-white/5 min-h-[38px] disabled:opacity-50"
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            <button
                              onClick={() => setConfirm({ id: c.id, type: 'reset' })}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-500/40 text-amber-300 text-xs font-semibold hover:bg-amber-500/10 transition-colors min-h-[38px]"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Repor histórico
                            </button>
                            <button
                              onClick={() => setConfirm({ id: c.id, type: 'delete' })}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-500/40 text-red-300 text-xs font-semibold hover:bg-red-500/10 transition-colors min-h-[38px]"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Apagar cliente
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

function InfoCell({ icon: Icon, label, value }) {
  return (
    <div className="rounded-xl bg-black/30 border border-white/10 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[10px] text-secondary/40 uppercase tracking-wider">
        <Icon className="w-3 h-3" /> {label}
      </div>
      <div className="text-secondary text-sm font-medium mt-0.5 break-all">{value}</div>
    </div>
  )
}
