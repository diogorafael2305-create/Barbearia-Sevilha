import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, KeyRound, Loader2, ShieldCheck, ShieldOff, UserCheck, X } from 'lucide-react'
import { db } from '../lib/db'
import { social } from '../lib/social'
import { triggers } from '../lib/triggers'
import { STAFF_GROUP, getStaff, useBarberRequests, useShopHours } from '../hooks/useShopData'

const appUrl = (import.meta.env.VITE_APP_URL || window.location.origin).replace(/\/$/, '')
export const BARBER_LINK = `${appUrl}/#/acesso-barbeiro`

// Create a barber's new-booking alerts (email + push), scoped to their OWN
// bookings when a staff member with the same email exists (the email the owner
// set in Config → Equipa). Without a matching staff member the alerts fall back
// to "every booking" (the same as the old behaviour).
async function setupAlerts(r, staff) {
  const email = String(r.email || '').toLowerCase()
  const member = staff.find(s => s.email && String(s.email).toLowerCase() === email)
  const when = member ? { barberId: member.id } : undefined
  const ids = []
  if (r.email) {
    const t = await triggers.create({
      collection: 'bookings', on: ['insert'], action: 'email', to: [r.email],
      subject: '💈 Nova marcação — {{clientName}}',
      body: 'Nova marcação na Barbearia Sevilha!\n\nCliente: {{clientName}}\nServiço: {{serviceName}}\nData: {{date}}\nHora: {{startLabel}} – {{endLabel}}\nPreço: {{priceLabel}}\nTelefone: {{clientPhone}}',
      ...(when ? { when } : {}),
    })
    if (t?.id) ids.push(t.id)
  }
  const p = await triggers.create({
    collection: 'bookings', on: ['insert'], action: 'push',
    title: '💈 Nova marcação',
    body: '{{clientName}} · {{serviceName}} · {{date}} às {{startLabel}}',
    target: { userId: r.userId },
    ...(when ? { when } : {}),
  })
  if (p?.id) ids.push(p.id)
  return ids
}

// Owner-only: the private barber link + approve / remove barbers.
// An approved barber becomes an admin of the staff group, so he sees every
// booking and client, and can edit all settings — from his own account.
export default function BarbersAccessSettings({ onMsg }) {
  const { requests, loading } = useBarberRequests()
  const [busy, setBusy] = useState(null)
  const [copied, setCopied] = useState(false)
  const { shop } = useShopHours()
  const staff = useMemo(() => getStaff(shop), [shop])

  const approved = requests.filter(r => r.status === 'approved')
  const pending = requests.filter(r => r.status !== 'approved')

  // Self-heal: older approvals created unfiltered alerts (they fired for every
  // booking). Re-create them scoped to the barber's own bookings once their
  // email is linked to a staff member. Runs only on the owner's session.
  useEffect(() => {
    if (loading) return
    ;(async () => {
      for (const r of approved) {
        if (r.triggerVersion === 2) continue
        for (const id of r.triggerIds || []) await triggers.remove(id).catch(() => {})
        let ids = []
        try { ids = await setupAlerts(r, staff) } catch { continue }
        await db.updateShared('barberRequests', r.id, { triggerIds: ids, triggerVersion: 2 }).catch(() => {})
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, approved.map(r => `${r.id}:${r.triggerVersion || 0}`).join(',')])

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(BARBER_LINK)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { onMsg(`Link: ${BARBER_LINK}`) }
  }

  async function approve(r) {
    setBusy(r.id)
    try {
      await social.appointAdmin(STAFF_GROUP, r.userId)
      // New-booking alerts for this barber (email + push), scoped to their own
      // bookings when their email matches a staff member.
      let ids = []
      try { ids = await setupAlerts(r, staff) } catch { /* alerts are best effort */ }
      await db.updateShared('barberRequests', r.id, { status: 'approved', triggerIds: ids, triggerVersion: 2 })
      onMsg(`${r.name || r.email} já tem acesso de barbeiro.`)
    } catch (e) {
      onMsg(`Não foi possível aprovar. ${e?.message || ''}`)
    }
    setBusy(null)
  }

  async function reject(r) {
    setBusy(r.id)
    try {
      await db.updateShared('barberRequests', r.id, { status: 'rejected' })
    } catch { onMsg('Não foi possível recusar.') }
    setBusy(null)
  }

  async function revoke(r) {
    if (!window.confirm(`Retirar o acesso de barbeiro a ${r.name || r.email}?`)) return
    setBusy(r.id)
    try {
      await social.revokeAdmin(STAFF_GROUP, r.userId)
      for (const id of r.triggerIds || []) await triggers.remove(id).catch(() => {})
      await db.updateShared('barberRequests', r.id, { status: 'revoked', triggerIds: [] })
      onMsg('Acesso retirado.')
    } catch (e) {
      onMsg(`Não foi possível retirar o acesso. ${e?.message || ''}`)
    }
    setBusy(null)
  }

  return (
    <section className="rise-in">
      <h2 className="flex items-center gap-2 font-display text-2xl text-secondary uppercase">
        <KeyRound className="w-5 h-5 text-primary" /> Acesso de barbeiros
      </h2>
      <p className="text-xs text-secondary/45 mt-1">
        Só tu vês esta secção. Envia o link privado ao barbeiro: ele entra com a conta dele e pede acesso. Depois aprovas aqui.
      </p>

      <div className="mt-3 rounded-2xl border border-primary/30 bg-primary/[0.06] p-4">
        <div className="text-[10px] font-bold uppercase tracking-wider text-primary">Link privado do barbeiro</div>
        <div className="mt-2 flex flex-col sm:flex-row gap-2">
          <div className="flex-1 min-w-0 rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-xs text-secondary/80 break-all">{BARBER_LINK}</div>
          <button
            onClick={copyLink}
            className="shrink-0 px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 flex items-center justify-center gap-1.5 min-h-[44px]"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copiado' : 'Copiar'}
          </button>
        </div>
      </div>

      {loading && <div className="mt-3 text-sm text-secondary/40 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> A carregar…</div>}

      {pending.length > 0 && (
        <div className="mt-3 space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-secondary/50">Pedidos de acesso</div>
          {pending.map(r => (
            <div key={r.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[160px]">
                <div className="text-sm font-semibold text-secondary">{r.name || 'Sem nome'}</div>
                <div className="text-xs text-secondary/50 break-all">{r.email}</div>
                {r.status !== 'pending' && (
                  <div className="text-[11px] text-secondary/40 mt-0.5">{r.status === 'rejected' ? 'Recusado' : 'Acesso retirado'}</div>
                )}
              </div>
              <div className="flex gap-2">
                {r.status === 'pending' && (
                  <button
                    onClick={() => reject(r)}
                    disabled={busy === r.id}
                    className="px-3 py-2.5 rounded-xl border border-white/15 text-secondary/70 text-xs font-bold hover:bg-white/5 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
                  >
                    <X className="w-4 h-4" /> Recusar
                  </button>
                )}
                <button
                  onClick={() => approve(r)}
                  disabled={busy === r.id}
                  className="px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
                >
                  {busy === r.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />} Aprovar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 space-y-2">
        <div className="text-[10px] font-bold uppercase tracking-wider text-secondary/50">Barbeiros com acesso</div>
        {approved.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/10 p-4 text-xs text-secondary/45">
            Ainda nenhum — por agora só tu (dono da app) tens acesso.
          </div>
        )}
        {approved.map(r => (
          <div key={r.id} className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4 flex flex-wrap items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="flex-1 min-w-[160px]">
              <div className="text-sm font-semibold text-secondary">{r.name || 'Sem nome'}</div>
              <div className="text-xs text-secondary/50 break-all">{r.email}</div>
            </div>
            <button
              onClick={() => revoke(r)}
              disabled={busy === r.id}
              className="px-3 py-2.5 rounded-xl border border-red-500/40 text-red-300 text-xs font-bold hover:bg-red-500/10 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
            >
              <ShieldOff className="w-4 h-4" /> Retirar acesso
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}
