import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Crop, Eye, EyeOff, ImagePlus, Loader2, Play, RotateCcw, Save, Trash2, Type, Upload, Wallpaper } from 'lucide-react'
import { saveShopConfig } from '../hooks/useShopData'
import { storage } from '../lib/storage'
import ShopLogo from './ShopLogo'
import ImageCropper from './ImageCropper'

const LOGO_ASPECTS = [
  { label: 'Oval do logo', value: 7 / 8 },
  { label: 'Quadrado', value: 1 },
  { label: 'Original', value: null },
]
// Abstract example background, used until the barber sets his own.
export const DEFAULT_HERO_BG = 'https://api.whacka.app/storage/v1/object/public/app-images/projects/a249e80f-15c9-42a6-bf8d-3193a91e8704/gen-cb7695e8-1790291363915.png'

const BG_ASPECTS = [
  { label: 'Paisagem 16:9', value: 16 / 9 },
  { label: 'Retrato 9:16', value: 9 / 16 },
  { label: 'Original', value: null },
]
const PHOTO_ASPECTS = [
  { label: 'Original', value: null },
  { label: 'Paisagem 16:9', value: 16 / 9 },
  { label: '4:3', value: 4 / 3 },
  { label: 'Quadrado', value: 1 },
  { label: 'Retrato 4:5', value: 4 / 5 },
]

// Barber's editor for the home page: logo (crop), texts, gallery visibility
// background, and photo/video gallery management.
export default function HomeMediaSettings({ shop, onMsg }) {
  const logoInput = useRef(null)
  const bgInput = useRef(null)
  const mediaInput = useRef(null)
  const [busy, setBusy] = useState(null) // 'logo' | 'media' | 'save' | 'texts'
  // crop = { src, kind: 'logo' | 'bg' | 'new-photo' | 'edit-photo', mediaId?, revoke? }
  const [crop, setCrop] = useState(null)
  const [title, setTitle] = useState(shop.heroTitle)
  const [tagline, setTagline] = useState(shop.heroTagline)

  useEffect(() => { setTitle(shop.heroTitle); setTagline(shop.heroTagline) }, [shop.heroTitle, shop.heroTagline])

  async function saveShop(patch) {
    await saveShopConfig(patch)
  }

  function closeCrop() {
    if (crop?.revoke) URL.revokeObjectURL(crop.src)
    setCrop(null)
  }

  function onLogoPick(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setCrop({ src: URL.createObjectURL(file), kind: 'logo', revoke: true })
  }

  function onBgPick(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setCrop({ src: URL.createObjectURL(file), kind: 'bg', revoke: true })
  }

  async function onCropDone(file) {
    const c = crop
    try {
      const prefix = c.kind === 'logo' ? 'logo' : c.kind === 'bg' ? 'fundo' : 'home'
      const { url } = await storage.upload(file, `${prefix}-${Date.now()}.${file.type === 'image/png' ? 'png' : 'jpg'}`)
      if (c.kind === 'logo') {
        await saveShop({ logoUrl: url })
        onMsg('Logo atualizado — já aparece no topo e na página inicial.')
      } else if (c.kind === 'bg') {
        await saveShop({ heroBgUrl: url })
        onMsg('Fundo da página inicial atualizado.')
      } else if (c.kind === 'new-photo') {
        await saveShop({ media: [...shop.media, { id: newId(), url, type: 'image' }] })
        onMsg('Foto adicionada.')
      } else {
        await saveShop({ media: shop.media.map(m => (m.id === c.mediaId ? { ...m, url } : m)) })
        onMsg('Foto editada.')
      }
      closeCrop()
    } catch (err) {
      onMsg(`Não foi possível guardar a imagem. ${err?.message || ''}`)
      throw err
    }
  }

  async function onMedia(e) {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return
    // A single photo goes straight into the editor.
    if (files.length === 1 && files[0].type.startsWith('image/')) {
      setCrop({ src: URL.createObjectURL(files[0]), kind: 'new-photo', revoke: true })
      return
    }
    setBusy('media')
    const added = []
    let failed = 0
    for (const file of files) {
      try {
        const isVideo = file.type.startsWith('video/')
        const ext = (file.name.split('.').pop() || (isVideo ? 'mp4' : 'jpg')).toLowerCase()
        const { url } = await storage.upload(file, `home-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`)
        added.push({ id: newId(), url, type: isVideo ? 'video' : 'image' })
      } catch {
        failed++
      }
    }
    if (added.length) {
      try { await saveShop({ media: [...shop.media, ...added] }) } catch { failed += added.length }
    }
    onMsg(failed
      ? `${added.length} ficheiro(s) adicionado(s), ${failed} falharam (máx. 25MB por ficheiro).`
      : `${added.length} ficheiro(s) adicionado(s). Toca em "cortar" numa foto para a editar.`)
    setBusy(null)
  }

  async function updateShop(patch, message) {
    setBusy('save')
    try {
      await saveShop(patch)
      if (message) onMsg(message)
    } catch { onMsg('Não foi possível guardar.') }
    setBusy(null)
  }

  function move(i, dir) {
    const j = i + dir
    if (j < 0 || j >= shop.media.length) return
    const next = [...shop.media]
    ;[next[i], next[j]] = [next[j], next[i]]
    updateShop({ media: next })
  }

  function remove(id) {
    if (!window.confirm('Remover este ficheiro da página inicial?')) return
    updateShop({ media: shop.media.filter(m => m.id !== id) }, 'Ficheiro removido.')
  }

  async function saveTexts() {
    setBusy('texts')
    try {
      await saveShop({ heroTitle: title.trim(), heroTagline: tagline.trim() })
      onMsg('Texto da página inicial guardado.')
    } catch { onMsg('Não foi possível guardar o texto.') }
    setBusy(null)
  }

  const textsChanged = title.trim() !== shop.heroTitle || tagline.trim() !== shop.heroTagline

  return (
    <section className="rise-in">
      <h2 className="flex items-center gap-2 font-display text-2xl text-secondary uppercase">
        <ImagePlus className="w-5 h-5 text-primary" /> Página inicial
      </h2>
      <p className="text-xs text-secondary/45 mt-1">O logo aparece no topo da app. O fundo é a imagem grande atrás do logo; as fotos e vídeos formam a galeria.</p>

      {/* Logo */}
      <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 flex flex-wrap items-center gap-4">
        <ShopLogo url={shop.logoUrl} className="w-16 h-20" />
        <div className="flex-1 min-w-[140px]">
          <div className="text-sm font-semibold text-secondary">Logo da barbearia</div>
          <div className="text-xs text-secondary/45">{shop.logoUrl ? 'Podes aproximar, cortar ou trocar.' : 'Ainda sem logo — carrega o teu (PNG ou JPG).'}</div>
        </div>
        <div className="flex gap-2">
          {shop.logoUrl && (
            <button
              onClick={() => setCrop({ src: shop.logoUrl, kind: 'logo' })}
              disabled={!!busy}
              className="px-3 py-2.5 rounded-xl border border-white/15 text-secondary/80 text-xs font-bold hover:bg-white/5 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
            >
              <Crop className="w-4 h-4" /> Editar
            </button>
          )}
          <button
            onClick={() => logoInput.current?.click()}
            disabled={!!busy}
            className="px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
          >
            <Upload className="w-4 h-4" /> {shop.logoUrl ? 'Trocar' : 'Carregar'}
          </button>
        </div>
        <input ref={logoInput} type="file" accept="image/*" className="hidden" onChange={onLogoPick} />
      </div>

      {/* Background image */}
      <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-secondary">
          <Wallpaper className="w-4 h-4 text-primary" /> Fundo da página inicial
        </div>
        <div className="mt-3 relative aspect-video max-w-md rounded-xl overflow-hidden border border-white/10 bg-black/40">
          <img src={shop.heroBgUrl || DEFAULT_HERO_BG} alt="" className="absolute inset-0 w-full h-full object-cover" onError={e => { e.currentTarget.style.opacity = '0.2' }} />
          {!shop.heroBgUrl && (
            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/60 text-secondary/80 text-[10px] font-bold">Imagem de exemplo</span>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            onClick={() => bgInput.current?.click()}
            disabled={!!busy}
            className="px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
          >
            <Upload className="w-4 h-4" /> {shop.heroBgUrl ? 'Trocar fundo' : 'Carregar fundo'}
          </button>
          {shop.heroBgUrl && (
            <>
              <button
                onClick={() => setCrop({ src: shop.heroBgUrl, kind: 'bg' })}
                disabled={!!busy}
                className="px-3 py-2.5 rounded-xl border border-white/15 text-secondary/80 text-xs font-bold hover:bg-white/5 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
              >
                <Crop className="w-4 h-4" /> Editar
              </button>
              <button
                onClick={() => updateShop({ heroBgUrl: '' }, 'Fundo reposto para a imagem de exemplo.')}
                disabled={!!busy}
                className="px-3 py-2.5 rounded-xl border border-white/15 text-secondary/80 text-xs font-bold hover:bg-white/5 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
              >
                <RotateCcw className="w-4 h-4" /> Usar exemplo
              </button>
            </>
          )}
        </div>
        <input ref={bgInput} type="file" accept="image/*" className="hidden" onChange={onBgPick} />
      </div>

      {/* Texts under the logo */}
      <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-secondary">
          <Type className="w-4 h-4 text-primary" /> Texto por baixo do logo
        </div>
        <label className="block">
          <span className="text-xs text-secondary/50">Título</span>
          <input
            value={title}
            onChange={e => setTitle(e.target.value)}
            maxLength={40}
            className="mt-1 w-full rounded-xl bg-black/30 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary"
          />
        </label>
        <label className="block">
          <span className="text-xs text-secondary/50">Frase</span>
          <textarea
            value={tagline}
            onChange={e => setTagline(e.target.value)}
            maxLength={160}
            rows={2}
            className="mt-1 w-full rounded-xl bg-black/30 border border-white/10 px-3 py-2.5 text-sm text-secondary focus:outline-none focus:border-primary resize-none"
          />
        </label>
        <button
          onClick={saveTexts}
          disabled={!textsChanged || !!busy}
          className="px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-bold hover:bg-primary/90 disabled:opacity-40 flex items-center gap-1.5 min-h-[44px]"
        >
          {busy === 'texts' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Guardar texto
        </button>
      </div>

      {/* Gallery */}
      <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <div className="flex items-center justify-between gap-3 pb-3 mb-3 border-b border-white/5">
          <div>
            <div className="text-sm font-semibold text-secondary">Mostrar galeria aos clientes</div>
            <div className="text-xs text-secondary/45">{shop.showGallery ? 'Visível na página inicial.' : 'Escondida — liga quando tiveres fotos.'}</div>
          </div>
          <button
            onClick={() => updateShop({ showGallery: !shop.showGallery }, shop.showGallery ? 'Galeria escondida.' : 'Galeria visível na página inicial.')}
            disabled={!!busy}
            className={`shrink-0 px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 min-h-[44px] transition-colors disabled:opacity-50 ${
              shop.showGallery ? 'bg-primary text-black hover:bg-primary/90' : 'border border-white/15 text-secondary/70 hover:bg-white/5'
            }`}
          >
            {shop.showGallery ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            {shop.showGallery ? 'Ligada' : 'Desligada'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-secondary">Fotos e vídeos</div>
            <div className="text-xs text-secondary/45">
              {shop.media.length ? `${shop.media.length} ficheiro(s)` : 'Ainda sem fotos na galeria.'} · máx. 25MB cada
            </div>
          </div>
          <button
            onClick={() => mediaInput.current?.click()}
            disabled={!!busy}
            className="shrink-0 px-4 py-2.5 rounded-xl border border-primary/40 text-primary text-xs font-bold hover:bg-primary/10 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
          >
            {busy === 'media' ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
            Adicionar
          </button>
          <input ref={mediaInput} type="file" accept="image/*,video/*" multiple className="hidden" onChange={onMedia} />
        </div>

        {shop.media.length > 0 && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
            {shop.media.map((m, i) => (
              <div key={m.id || m.url} className="rounded-xl overflow-hidden border border-white/10 bg-black/30">
                <div className="relative aspect-video bg-white/5">
                  {m.type === 'video' ? (
                    <>
                      <video src={`${m.url}#t=0.5`} muted playsInline preload="metadata" className="absolute inset-0 w-full h-full object-cover" />
                      <Play className="absolute bottom-2 right-2 w-4 h-4 text-white drop-shadow" />
                    </>
                  ) : (
                    <img src={m.url} alt="" className="absolute inset-0 w-full h-full object-cover" onError={e => { e.currentTarget.style.opacity = '0.2' }} />
                  )}
                </div>
                <div className="grid grid-cols-4 p-1">
                  <IconBtn onClick={() => move(i, -1)} disabled={i === 0 || !!busy} title="Mover para trás"><ArrowUp className="w-4 h-4" /></IconBtn>
                  <IconBtn onClick={() => move(i, 1)} disabled={i === shop.media.length - 1 || !!busy} title="Mover para a frente"><ArrowDown className="w-4 h-4" /></IconBtn>
                  <IconBtn
                    onClick={() => setCrop({ src: m.url, kind: 'edit-photo', mediaId: m.id })}
                    disabled={m.type === 'video' || !!busy}
                    title="Cortar / aproximar"
                  ><Crop className="w-4 h-4" /></IconBtn>
                  <IconBtn onClick={() => remove(m.id)} disabled={!!busy} title="Remover" danger><Trash2 className="w-4 h-4" /></IconBtn>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {crop && (
        <ImageCropper
          src={crop.src}
          title={crop.kind === 'logo' ? 'Editar logo' : crop.kind === 'bg' ? 'Editar fundo' : 'Editar foto'}
          aspects={crop.kind === 'logo' ? LOGO_ASPECTS : crop.kind === 'bg' ? BG_ASPECTS : PHOTO_ASPECTS}
          oval={crop.kind === 'logo'}
          output={crop.kind === 'logo' ? 'png' : 'jpeg'}
          onCancel={closeCrop}
          onDone={onCropDone}
        />
      )}
    </section>
  )
}

function newId() {
  return `m${Date.now()}${Math.random().toString(36).slice(2, 6)}`
}

function IconBtn({ children, danger, ...props }) {
  return (
    <button
      {...props}
      className={`h-10 rounded-lg flex items-center justify-center transition-colors disabled:opacity-25 ${
        danger ? 'text-red-300 hover:bg-red-500/15' : 'text-secondary/60 hover:bg-white/10 hover:text-secondary'
      }`}
    >
      {children}
    </button>
  )
}
