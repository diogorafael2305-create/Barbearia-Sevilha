import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Clock, Loader2, Lock, LogOut, Scissors, Send, ShieldAlert } from 'lucide-react'
import { auth } from '../lib/auth'
import { db } from '../lib/db'
import { social } from '../lib/social'
import { STAFF_GROUP, refreshBarber, useBarberRequests, useIsBarber } from '../hooks/useShopData'

// Private barber entry — NOT linked anywhere in the client navigation.
// The owner goes straight in. Anyone else signs in with their own account and
// asks for access; the owner approves in Config → Acesso de barbeiros.
export default function BarberAccess() {
  const navigate = useNavigate()
  const isBarber = useIsBarber()
  const [user, setUser] = useState(() => auth.getCurrentUser())
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const { requests } = useBarberRequests()

  useEffect(() => auth.onAuthChange(setUser), [])
  useEffect(() => { if (user && isBarber) navigate('/painel', { replace: true }) }, [user, isBarber, navigate])

  const signedIn = !!user && auth.isAuthenticated()
  const myRequest = signedIn ? requests.find(r => r.userId === user.id) : null

  // As soon as the owner approves, re-check and go in.
  useEffect(() => { if (myRequest?.status === 'approved') refreshBarber() }, [myRequest?.status])

  async function onSignIn() {
    setBusy(true)
    const u = await auth.signIn()
    setBusy(false)
    if (u) setUser(u)
  }

  async function requestAccess() {
    if (!name.trim()) { setError('Escreve o teu nome.'); return }
    setBusy(true); setError('')
    try {
      await social.joinGroup(STAFF_GROUP)
      await db.upsertShared('barberRequests', {
        name: name.trim(),
        email: user?.email || '',
        userId: user.id,
        status: 'pending',
      }, user.id, { groupId: STAFF_GROUP, visibleTo: 'creator-and-admin', writableBy: 'admins' })
    } catch (e) {
      setError(`Não foi possível enviar o pedido. ${e?.message || ''}`)
    }
    setBusy(false)
  }

  function signOut() {
    auth.signOut()
    setUser(null)
  }

  return (
    <div className="h-full overflow-y-auto px-4 py-8 flex items-center justify-center">
      <div className="w-full max-w-sm rise-in">
        <div className="rounded-3xl border border-primary/40 bg-primary/[0.06] barber-stripes p-7 text-center">
          <div className="w-16 h-16 mx-auto rounded-full bg-primary/15 border border-primary/40 flex items-center justify-center mb-4">
            <Lock className="w-7 h-7 text-primary" />
          </div>
          <h1 className="font-display text-4xl text-secondary">Acesso do Barbeiro</h1>
          <p className="text-secondary/55 text-sm mt-2">
            Área privada de gestão da Barbearia Sevilha. Este link não é partilhado com clientes.
          </p>

          {!signedIn && (
            <button
              onClick={onSignIn}
              disabled={busy}
              className="mt-6 w-full px-6 py-3.5 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors min-h-[48px] flex items-center justify-center gap-2"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Entrar / criar conta de barbeiro
            </button>
          )}

          {signedIn && isBarber && (
            <div className="mt-6 flex items-center justify-center gap-2 text-primary text-sm font-semibold">
              <Loader2 className="w-4 h-4 animate-spin" /> A entrar no painel…
            </div>
          )}

          {signedIn && !isBarber && (
            <div className="mt-6 space-y-3 text-left">
              <div className="text-xs text-secondary/50 text-center">
                Sessão iniciada como <strong className="text-secondary/80">{user.email || user.displayName}</strong>
              </div>

              {!myRequest && (
                <>
                  <label className="block">
                    <span className="text-xs text-secondary/50">O teu nome</span>
                    <input
                      value={name}
                      onChange={e => setName(e.target.value)}
                      maxLength={60}
                      className="mt-1 w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary"
                    />
                  </label>
                  <button
                    onClick={requestAccess}
                    disabled={busy}
                    className="w-full px-6 py-3.5 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 disabled:opacity-50 min-h-[48px] flex items-center justify-center gap-2"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    Pedir acesso de barbeiro
                  </button>
                </>
              )}

              {myRequest?.status === 'pending' && (
                <div className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 text-xs text-primary flex items-start gap-2">
                  <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Pedido enviado. Assim que for aprovado, entras automaticamente no painel.</span>
                </div>
              )}

              {myRequest?.status === 'approved' && (
                <div className="flex items-center justify-center gap-2 text-primary text-sm font-semibold">
                  <Loader2 className="w-4 h-4 animate-spin" /> Aprovado — a entrar…
                </div>
              )}

              {(myRequest?.status === 'rejected' || myRequest?.status === 'revoked') && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-300 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Esta conta não tem acesso de barbeiro. Fala com o responsável da app.</span>
                </div>
              )}

              {error && <div className="text-xs text-red-300">{error}</div>}

              <button
                onClick={signOut}
                className="w-full px-6 py-3 rounded-xl border border-white/15 text-secondary/80 font-medium text-sm hover:bg-white/5 transition-colors min-h-[48px] flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" /> Terminar sessão
              </button>
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-secondary/25">
          <Scissors className="w-3 h-3" /> Barbearia Sevilha — gestão
        </div>
      </div>
    </div>
  )
}
