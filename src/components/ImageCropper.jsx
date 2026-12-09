import { useEffect, useRef, useState } from 'react'
import { Check, Loader2, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react'

// Full-screen crop editor: drag to position, pinch / slider to zoom, rotate,
// and pick a frame shape. Returns a cropped File via onDone(file).
//   src      — object URL (new file) or an existing https URL
//   aspects  — [{ label, value }] where value = width / height (null = original)
//   oval     — show an oval guide (for the logo)
//   output   — 'png' keeps transparency (logo); 'jpeg' for photos
export default function ImageCropper({ src, aspects, oval = false, output = 'jpeg', title = 'Editar imagem', onCancel, onDone }) {
  const boxRef = useRef(null)
  const imgRef = useRef(null)
  const pointers = useRef(new Map())
  const pinch = useRef(null)
  const drag = useRef(null)

  const [img, setImg] = useState(null) // { w, h } after rotation
  const [error, setError] = useState('')
  const [rotation, setRotation] = useState(0)
  const [aspectIdx, setAspectIdx] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const [box, setBox] = useState({ w: 300, h: 300 })
  const [saving, setSaving] = useState(false)

  // Load the image (crossOrigin so an already-uploaded photo can be re-cropped).
  useEffect(() => {
    const el = new Image()
    if (/^https?:/.test(src)) el.crossOrigin = 'anonymous'
    el.onload = () => { imgRef.current = el; setImg({ w: el.naturalWidth, h: el.naturalHeight }) }
    el.onerror = () => setError('Não foi possível abrir esta imagem para editar.')
    el.src = src
  }, [src])

  const rotated = rotation % 180 !== 0
  const iw = img ? (rotated ? img.h : img.w) : 1
  const ih = img ? (rotated ? img.w : img.h) : 1
  const aspect = aspects[aspectIdx]?.value || iw / ih

  // Fit the crop frame inside the available area.
  useEffect(() => {
    function measure() {
      const maxW = Math.min(window.innerWidth - 40, 560)
      const maxH = Math.min(window.innerHeight * 0.55, 560)
      let w = maxW, h = w / aspect
      if (h > maxH) { h = maxH; w = h * aspect }
      setBox({ w: Math.round(w), h: Math.round(h) })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [aspect])

  const baseScale = Math.max(box.w / iw, box.h / ih)
  const scale = baseScale * zoom

  function clamp(p, s = scale) {
    const mx = Math.max(0, (iw * s - box.w) / 2)
    const my = Math.max(0, (ih * s - box.h) / 2)
    return { x: Math.min(mx, Math.max(-mx, p.x)), y: Math.min(my, Math.max(-my, p.y)) }
  }

  // Re-clamp when frame / zoom / rotation change.
  useEffect(() => { setPos(p => clamp(p)) }, [box.w, box.h, zoom, rotation, img])
  useEffect(() => { setZoom(1); setPos({ x: 0, y: 0 }) }, [aspectIdx, rotation])

  function setZoomClamped(z) { setZoom(Math.min(5, Math.max(1, z))) }

  function onPointerDown(e) {
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) {
      drag.current = { sx: e.clientX, sy: e.clientY, pos }
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom }
      drag.current = null
    }
  }
  function onPointerMove(e) {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      setZoomClamped(pinch.current.zoom * (d / pinch.current.dist))
    } else if (drag.current) {
      const { sx, sy, pos: p0 } = drag.current
      setPos(clamp({ x: p0.x + (e.clientX - sx), y: p0.y + (e.clientY - sy) }))
    }
  }
  function onPointerUp(e) {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (pointers.current.size === 1) {
      const [p] = [...pointers.current.values()]
      drag.current = { sx: p.x, sy: p.y, pos }
    } else if (pointers.current.size === 0) drag.current = null
  }
  function onWheel(e) {
    setZoomClamped(zoom * (e.deltaY < 0 ? 1.08 : 0.93))
  }

  async function save() {
    if (!imgRef.current) return
    setSaving(true)
    try {
      // 1) Rotated full image on a canvas.
      const el = imgRef.current
      const rc = document.createElement('canvas')
      rc.width = iw; rc.height = ih
      const rctx = rc.getContext('2d')
      rctx.translate(iw / 2, ih / 2)
      rctx.rotate((rotation * Math.PI) / 180)
      rctx.drawImage(el, -img.w / 2, -img.h / 2)

      // 2) Crop rectangle in source pixels.
      const sw = box.w / scale, sh = box.h / scale
      const sx = iw / 2 - (box.w / 2 + pos.x) / scale
      const sy = ih / 2 - (box.h / 2 + pos.y) / scale
      const maxOut = output === 'png' ? 1000 : 1800
      const k = Math.min(1, maxOut / Math.max(sw, sh))
      const out = document.createElement('canvas')
      out.width = Math.round(sw * k); out.height = Math.round(sh * k)
      const octx = out.getContext('2d')
      if (output !== 'png') { octx.fillStyle = '#000'; octx.fillRect(0, 0, out.width, out.height) }
      octx.imageSmoothingQuality = 'high'
      octx.drawImage(rc, sx, sy, sw, sh, 0, 0, out.width, out.height)

      const type = output === 'png' ? 'image/png' : 'image/jpeg'
      const blob = await new Promise((res, rej) => out.toBlob(b => (b ? res(b) : rej(new Error('blob'))), type, 0.88))
      const file = new File([blob], `edit-${Date.now()}.${output === 'png' ? 'png' : 'jpg'}`, { type })
      await onDone(file)
    } catch {
      setError('Não foi possível editar esta imagem. Tenta carregá-la de novo a partir do telemóvel.')
      setSaving(false)
    }
  }

  return (
    <div className="app-modal fixed inset-0 z-40 bg-black/95 flex flex-col fade-in pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]">
      <div className="shrink-0 flex items-center justify-between px-4 py-3">
        <button onClick={onCancel} disabled={saving} className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center text-white hover:bg-white/15">
          <X className="w-5 h-5" />
        </button>
        <div className="font-display text-xl text-white uppercase tracking-wide">{title}</div>
        <button
          onClick={save}
          disabled={!img || saving || !!error}
          className="h-11 px-4 rounded-xl bg-primary text-black font-bold text-sm flex items-center gap-1.5 disabled:opacity-40"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Guardar
        </button>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center px-5">
        {error ? (
          <div className="max-w-sm text-center text-sm text-red-300">{error}</div>
        ) : !img ? (
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
        ) : (
          <div
            ref={boxRef}
            className="relative overflow-hidden touch-none select-none cursor-grab active:cursor-grabbing bg-white/5"
            style={{ width: box.w, height: box.h }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={onWheel}
          >
            <img
              src={src}
              alt=""
              draggable={false}
              className="absolute left-1/2 top-1/2 max-w-none pointer-events-none"
              style={{
                width: img.w * scale,
                height: img.h * scale,
                transform: `translate(-50%, -50%) translate(${pos.x}px, ${pos.y}px) rotate(${rotation}deg)`,
              }}
            />
            {/* Guides */}
            <div className="absolute inset-0 pointer-events-none border-2 border-primary/80" />
            {oval && (
              <div className="absolute inset-0 pointer-events-none rounded-[50%] shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] border-2 border-white/70" />
            )}
            {!oval && (
              <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3">
                {Array.from({ length: 9 }).map((_, i) => <div key={i} className="border border-white/15" />)}
              </div>
            )}
          </div>
        )}
      </div>

      {img && !error && (
        <div className="shrink-0 px-5 pb-5 pt-3 max-w-xl w-full mx-auto space-y-4">
          <div className="flex items-center gap-3">
            <button onClick={() => setZoomClamped(zoom - 0.2)} className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center text-white"><ZoomOut className="w-5 h-5" /></button>
            <input
              type="range" min="1" max="5" step="0.01" value={zoom}
              onChange={e => setZoomClamped(parseFloat(e.target.value))}
              className="flex-1 accent-[rgb(var(--color-primary))]"
            />
            <button onClick={() => setZoomClamped(zoom + 0.2)} className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center text-white"><ZoomIn className="w-5 h-5" /></button>
            <button onClick={() => setRotation(r => (r + 90) % 360)} className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center text-white" title="Rodar"><RotateCw className="w-5 h-5" /></button>
          </div>
          {aspects.length > 1 && (
            <div className="flex flex-wrap gap-2 justify-center">
              {aspects.map((a, i) => (
                <button
                  key={a.label}
                  onClick={() => setAspectIdx(i)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold min-h-[40px] transition-colors ${
                    i === aspectIdx ? 'bg-primary text-black' : 'bg-white/10 text-white/75 hover:bg-white/15'
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          )}
          <p className="text-center text-[11px] text-white/45">Arrasta para posicionar · aperta com dois dedos ou usa a barra para aproximar</p>
        </div>
      )}
    </div>
  )
}
