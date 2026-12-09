import { useState } from 'react'
import { Eye, EyeOff, Loader2, Megaphone, Pencil, Plus, Trash2, X } from 'lucide-react'
import { format } from 'date-fns'
import { pt } from 'date-fns/locale'
import { saveShopConfig } from '../hooks/useShopData'

const EMPTY = { title: '', text: '', until: '' }

// Barber's "Avisos" manager — notices shown to clients on the home page.
export default function AnnouncementsSettings({ shop, onMsg }) {
  const [draft, setDraft] = useState(EMPTY)
  const [editingId, setEditingId] = useState(null)
  const [busy, setBusy] = useState(false)
  const list = shop.announcements

  async function saveList(next, message) {
    setBusy(true)
    try {
      await saveShopConfig({ announcements: next })
      if (message) onMsg(message)
      return true
    } catch {
      onMsg('Não foi possível guardar o aviso.')
      return false
    } finally { setBusy(false) }
  }

  async function submit() {
    const title = draft.title.trim()
    const text = draft.text.trim()
    if (!title && !text) { onMsg('Escreve um título ou uma mensagem.'); return }
    let next
    if (editingId) {
      next = list.map(a => (a.id === editingId ? { ...a, title, text, until: draft.until || '' } : a))
    } else {
      next = [{ id: `a${Date.now()}`, title, text, until: draft.until || '', active: true, createdAt: new Date().toISOString() }, ...list]
    }
    const ok = await saveList(next, editingId ? 'Aviso atualizado.' : 'Aviso publicado na página inicial.')
    if (ok) { setDraft(EMPTY); setEditingId(null) }
  }

  function edit(a) {
    setEditingId(a.id)
    setDraft({ title: a.title || '', text: a.text || '', until: a.until || '' })
  }

  function toggle(a) {
    saveList(list.map(x => (x.id === a.id ? { ...x, active: x.active === false } : x)), a.active === false ? 'Aviso visível.' : 'Aviso escondido.')
  }

  function remove(a) {
    if (!window.confirm('Apagar este aviso?')) return
    saveList(list.filter(x => x.id !== a.id), 'Aviso apagado.')
    if (editingId === a.id) { setEditingId(null); setDraft(EMPTY) }
  }

  const today = format(new Date(), 'yyyy-MM-dd')

  return (
    <section className="rise-in">
      <h2 className="flex items-center gap-2 font-display text-2xl text-secondary uppercase">
        <Megaphone className="w-5 h-5 text-primary" /> Avisos
      </h2>
      <p className="text-xs text-secondary/45 mt-1">Os avisos aparecem aos clientes no topo da página inicial. Podes definir até quando ficam visíveis.</p>

      <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
        <input
          value={draft.title}
          onChange={e => setDraft(d => ({ ...d, title: e.target.value }))}
          placeholder="Título (ex: Horário especial no Natal)"
          maxLength={60}
          className="w-full rounded-xl bg-black/30 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/30 focus:outline-none focus:border-primary"
        />
        <textarea
          value={draft.text}
          onChange={e => setDraft(d => ({ ...d, text: e.target.value }))}
          placeholder="Mensagem para os clientes"
          maxLength={400}
          rows={3}
          className="w-full rounded-xl bg-black/30 border border-white/10 px-3 py-2.5 text-sm text-secondary placeholder:text-secondary/30 focus:outline-none focus:border-primary resize-none"
        />
        <label className="flex flex-wrap items-center gap-2 text-xs text-secondary/55">
          Visível até (opcional)
          <input
            type="date"
            value={draft.until}
            min={today}
            onChange={e => setDraft(d => ({ ...d, until: e.target.value }))}
            className="rounded-xl bg-black/30 border border-white/10 px-3 py-2 text-sm text-secondary focus:outline-none focus:border-primary"
          />
          {draft.until && (
            <button onClick={() => setDraft(d => ({ ...d, until: '' }))} className="text-secondary/50 hover:text-secondary underline">limpar</button>
          )}
        </label>
        <div className="flex gap-2">
          <button
            onClick={submit}
            disabled={busy}
            className="px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            {editingId ? 'Guardar alterações' : 'Publicar aviso'}
          </button>
          {editingId && (
            <button
              onClick={() => { setEditingId(null); setDraft(EMPTY) }}
              className="px-4 py-2.5 rounded-xl border border-white/15 text-secondary/70 text-xs font-bold hover:bg-white/5 flex items-center gap-1.5 min-h-[44px]"
            >
              <X className="w-4 h-4" /> Cancelar edição
            </button>
          )}
        </div>
      </div>

      {list.length > 0 && (
        <div className="mt-3 space-y-2">
          {list.map(a => {
            const expired = a.until && a.until < today
            const hidden = a.active === false
            return (
              <div key={a.id} className={`rounded-2xl border p-4 flex gap-3 ${hidden || expired ? 'border-white/5 bg-white/[0.015] opacity-60' : 'border-primary/30 bg-primary/5'}`}>
                <div className="flex-1 min-w-0">
                  {a.title && <div className="font-semibold text-secondary text-sm">{a.title}</div>}
                  {a.text && <div className="text-xs text-secondary/65 mt-0.5 whitespace-pre-line">{a.text}</div>}
                  <div className="text-[10px] text-secondary/40 mt-1.5">
                    {hidden ? 'Escondido' : expired ? 'Expirado' : 'Visível'}
                    {a.until && ` · até ${format(new Date(a.until + 'T12:00:00'), "d 'de' MMM", { locale: pt })}`}
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-1 shrink-0">
                  <SmallBtn onClick={() => edit(a)} disabled={busy} title="Editar"><Pencil className="w-4 h-4" /></SmallBtn>
                  <SmallBtn onClick={() => toggle(a)} disabled={busy} title={hidden ? 'Mostrar' : 'Esconder'}>
                    {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </SmallBtn>
                  <SmallBtn onClick={() => remove(a)} disabled={busy} title="Apagar" danger><Trash2 className="w-4 h-4" /></SmallBtn>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function SmallBtn({ children, danger, ...props }) {
  return (
    <button
      {...props}
      className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors disabled:opacity-30 ${
        danger ? 'text-red-300 hover:bg-red-500/15' : 'text-secondary/60 hover:bg-white/10 hover:text-secondary'
      }`}
    >
      {children}
    </button>
  )
}
