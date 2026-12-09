import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { auth } from '../lib/auth'
import { db } from '../lib/db'
import { CalendarPlus, Clock3, Loader2, TicketCheck, Trash2, X } from 'lucide-react'
import { useBookings, useIsBarber, useShopHours } from '../hooks/useShopData'
import { dateToStr, daysUntil, durationLabel, euros, formatDayLong } from '../utils/time'

export default function MyBookings() {
  const { bookings, loading } = useBookings()
  const isBarber = useIsBarber()
  const { shop } = useShopHours()
  const [confirmId, setConfirmId] = useState(null)
  const [lateInfo, setLateInfo] = useState(null)
  const [busy, setBusy] = useState(false)

  const userId = auth.getCurrentUser()?.id

  // For the barber this list would show every client's booking (admin read);
  // keep this page personal — filter to their own rows.
  const mine = useMemo(() => {
    const rows = isBarber ? bookings.filter(b => b._createdBy === userId) : bookings
    return rows.filter(b => b.status !== 'cancelled')
  }, [bookings, isBarber, userId])

  const today = dateToStr(new Date())
  const upcoming = mine
    .filter(b => b.date >= today)
    .sort((a, b) => (a.date + a.startMin).localeCompare(b.date + b.startMin))
  const past = mine
    .filter(b => b.date < today)
    .sort((a, b) => (b.date + b.startMin).localeCompare(a.date + a.startMin))

  // Free self-service cancel — at least 2 days out.
  async function cancel(b) {
    setBusy(true)
    try {
      await db.updateShared('bookings', b.id, { status: 'cancelled' })
      if (b.holdId) await db.deleteShared('holds', b.holdId).catch(() => {})
    } catch { /* permission edge — surface nothing destructive */ }
    setConfirmId(null)
    setBusy(false)
  }

  // Late cancel → the client sends a REQUEST; the barber approves or rejects it.
  async function requestCancel(b, reason) {
    setBusy(true)
    try {
      await db.updateShared('bookings', b.id, {
        cancelRequested: true,
        cancelReason: reason?.trim() || '',
      })
    } catch { /* ignore */ }
    setLateInfo(null)
    setBusy(false)
  }

  if (!auth.isAuthenticated()) {
    return (
      <div className="h-full overflow-y-auto px-4 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-10">
        <div className="max-w-2xl mx-auto pt-16 text-center">
          <TicketCheck className="w-10 h-10 text-primary/50 mx-auto" />
          <h1 className="font-display text-3xl text-secondary mt-4">As minhas marcações</h1>
          <p className="text-sm text-secondary/50 mt-2">Entra na tua conta para veres as tuas marcações.</p>
          <button
            onClick={() => auth.signIn()}
            className="mt-5 px-6 py-3 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 transition-colors"
          >
            Entrar
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full overflow-y-auto px-4 md:px-8 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-10">
      <div className="max-w-3xl mx-auto w-full pt-6 md:pt-10">
        <h1 className="font-display text-4xl text-secondary rise-in">As minhas marcações</h1>

        {loading ? (
          <div className="flex items-center gap-2 text-secondary/40 text-sm mt-6"><Loader2 className="w-4 h-4 animate-spin" /> A carregar…</div>
        ) : (
          <>
            <section className="mt-6">
              <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-primary">Próximas</h2>
              {upcoming.length === 0 ? (
                <div className="mt-3 rounded-2xl border border-dashed border-white/15 p-8 text-center">
                  <p className="text-sm text-secondary/45">Ainda não tens marcações futuras.</p>
                  <Link
                    to="/marcar"
                    className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-black font-semibold text-sm hover:bg-primary/90 transition-colors"
                  >
                    <CalendarPlus className="w-4 h-4" /> Marcar agora
                  </Link>
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  {upcoming.map(b => (
                    <BookingCard
                      key={b.id}
                      b={b}
                      freeCancel={daysUntil(b.date) >= 2}
                      onCancel={() => (daysUntil(b.date) >= 2 ? setConfirmId(b.id) : setLateInfo(b))}
                      confirmId={confirmId}
                      busy={busy}
                      onConfirmCancel={() => cancel(b)}
                      onDismiss={() => setConfirmId(null)}
                    />
                  ))}
                </div>
              )}
            </section>

            {past.length > 0 && (
              <section className="mt-8">
                <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-secondary/40">Histórico</h2>
                <div className="mt-3 space-y-3">
                  {past.slice(0, 20).map(b => (
                    <BookingCard key={b.id} b={b} past />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {lateInfo && (
        <LateCancelSheet
          b={lateInfo}
          shop={shop}
          busy={busy}
          onClose={() => setLateInfo(null)}
          onRequest={requestCancel}
        />
      )}
    </div>
  )
}

function LateCancelSheet({ b, shop, busy, onClose, onRequest }) {
  const half = b.price != null ? Number(b.price) / 2 : null
  const halfLabel = half != null ? euros(half) : 'Sob consulta'
  const [reason, setReason] = useState('')
  const [requested, setRequested] = useState(false)
  const [copied, setCopied] = useState(false)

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
        <h2 className="font-display text-3xl text-secondary">Cancelamento com taxa</h2>
        <p className="text-xs text-secondary/50 mt-1">{b.serviceName} · {formatDayLong(b.date)} · {b.startLabel}–{b.endLabel}</p>
        <div className="mt-4 rounded-2xl bg-black/30 border border-white/10 p-4 text-sm text-secondary/80 space-y-2">
          <p>O cancelamento é grátis apenas até <strong>2 dias antes</strong> da marcação. Faltam menos de 2 dias.</p>
          <p className="text-secondary/60">Tens duas opções:</p>
          <ul className="list-disc pl-5 space-y-1 text-secondary/70">
            <li>Pedir o cancelamento ao barbeiro (ele aprova ou recusa), ou</li>
            <li>Pagar metade do valor (<span className="text-primary font-semibold">{halfLabel}</span>) via MbWay e o barbeiro cancela.</li>
          </ul>
        </div>
        {shop.mbway && (
          <div className="mt-3 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs text-secondary/70">
            <span className="text-secondary/40">MbWay: </span>
            <span className="text-secondary font-semibold">{shop.mbway}</span>
            <span className="text-secondary/40"> — envia {halfLabel} e indica a tua marcação.</span>
          </div>
        )}
        {(shop.contacts?.phone || shop.contacts?.email) && (
          <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-secondary/70 space-y-1">
            {shop.contacts?.phone && <div><span className="text-secondary/40">Telefone: </span>{shop.contacts.phone}</div>}
            {shop.contacts?.email && <div><span className="text-secondary/40">Email: </span>{shop.contacts.email}</div>}
          </div>
        )}

        {!requested ? (
          <>
            <textarea
              value={reason}
              onChange={e => setReason(e.target.value)}
              rows={2}
              placeholder="Motivo (opcional)"
              className="mt-4 w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/25 focus:outline-none focus:border-primary/60 resize-none"
            />
            <button
              onClick={() => { onRequest(b, reason); setRequested(true) }}
              disabled={busy}
              className="mt-3 w-full px-6 py-3.5 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors min-h-[48px] flex items-center justify-center gap-2"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Pedir cancelamento ao barbeiro
            </button>
            <button onClick={onClose} className="mt-2 w-full px-6 py-3 rounded-xl border border-white/15 text-secondary/70 text-sm hover:bg-white/5 transition-colors min-h-[44px]">
              Voltar
            </button>
          </>
        ) : (
          <div className="mt-4 rounded-xl border border-primary/40 bg-primary/10 p-4 text-center">
            <Clock3 className="w-6 h-6 text-primary mx-auto mb-2" />
            <p className="text-sm font-semibold text-secondary">Pedido enviado</p>
            <p className="text-xs text-secondary/60 mt-1">O barbeiro vai rever o teu pedido de cancelamento.</p>
            <button onClick={onClose} className="mt-3 px-5 py-2.5 rounded-xl bg-primary text-black text-sm font-bold hover:bg-primary/90 transition-colors min-h-[44px]">
              Entendido
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function BookingCard({ b, past, freeCancel, onCancel, onConfirmCancel, onDismiss, confirmId, busy }) {
  const confirming = confirmId === b.id
  const pending = b.cancelRequested && b.status !== 'cancelled'
  return (
    <div className={`rounded-2xl border p-4 rise-in ${past ? 'border-white/5 bg-white/[0.02] opacity-60' : 'border-primary/25 bg-primary/[0.06]'}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-semibold text-secondary text-sm">{b.serviceName}</div>
          <div className="text-xs text-secondary/50 mt-1">{formatDayLong(b.date)}</div>
          <div className="text-primary font-display text-xl leading-none mt-1.5">
            {b.startLabel} – {b.endLabel}
            <span className="text-secondary/40 font-body text-[11px] ml-2">{durationLabel(b.durationMin)}</span>
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-primary font-display text-2xl leading-none">{b.priceLabel || euros(b.price)}</div>
          {past && <div className="text-[10px] uppercase tracking-wider text-secondary/30 mt-1">Concluída</div>}
        </div>
      </div>

      {!past && pending && (
        <div className="mt-3 pt-3 border-t border-white/10 flex items-center gap-2 text-xs text-amber-300">
          <Clock3 className="w-3.5 h-3.5" /> A aguardar aprovação do barbeiro para cancelar
        </div>
      )}

      {!past && !pending && (
        confirming ? (
          <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between gap-3">
            <span className="text-xs text-red-300">Cancelar esta marcação?</span>
            <div className="flex gap-2">
              <button onClick={onDismiss} className="px-3 py-2 rounded-lg border border-white/15 text-secondary/70 text-xs hover:bg-white/5 min-h-[36px]">Não</button>
              <button
                onClick={onConfirmCancel}
                disabled={busy}
                className="px-3 py-2 rounded-lg bg-red-500/20 border border-red-500/40 text-red-300 text-xs font-semibold hover:bg-red-500/30 disabled:opacity-50 min-h-[36px] flex items-center gap-1.5"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />} Sim, cancelar
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={onCancel}
            className="mt-3 pt-3 border-t border-white/10 flex items-center gap-1.5 text-xs text-secondary/40 hover:text-red-300 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" /> {freeCancel ? 'Cancelar marcação' : 'Cancelar (aplica-se taxa)'}
          </button>
        )
      )}
    </div>
  )
}
