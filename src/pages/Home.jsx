import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  CalendarCheck2, CalendarPlus, ChevronRight, Clock, CreditCard, Info, Mail, MapPin, Megaphone, Phone, Play, Scissors, X,
} from 'lucide-react'
import { auth } from '../lib/auth'
import { useBookings, useIsBarber, useServices, useShopHours } from '../hooks/useShopData'
import ShopLogo from '../components/ShopLogo'
import { useClientView } from '../hooks/useClientView'
import { DEFAULT_HERO_BG } from '../components/HomeMediaSettings'
import { addDays, dateToStr, durationLabel, euros, formatDayLong, minToHHMM } from '../utils/time'

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]
const WEEKDAY_NAMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

export default function Home() {
  const navigate = useNavigate()
  const { shop, hours } = useShopHours()
  const { services } = useServices()
  const { bookings } = useBookings()
  const realBarber = useIsBarber()
  const clientView = useClientView()
  // In "modo cliente" a barber sees the home page exactly as a client does.
  const isBarber = realBarber && !clientView
  const [signedIn, setSignedIn] = useState(() => auth.isAuthenticated())
  const [viewer, setViewer] = useState(null)
  const [popup, setPopup] = useState(null)

  useEffect(() => auth.onAuthChange(() => setSignedIn(auth.isAuthenticated())), [])

  // Hero background: the barber's own image, or the abstract example.
  const hero = { type: 'image', url: shop.heroBgUrl || DEFAULT_HERO_BG }
  // Gallery only when the barber switched it on and has his own photos.
  const gallery = shop.showGallery ? shop.media : []

  // The signed-in client's next booking.
  const userId = auth.getCurrentUser()?.id
  const nextBooking = useMemo(() => {
    if (!signedIn) return null
    const today = dateToStr(new Date())
    const mine = (realBarber ? bookings.filter(b => b._createdBy === userId) : bookings)
      .filter(b => b.status !== 'cancelled' && b.date >= today)
      .sort((a, b) => (a.date + String(a.startMin).padStart(4, '0')).localeCompare(b.date + String(b.startMin).padStart(4, '0')))
    return mine[0] || null
  }, [bookings, signedIn, realBarber, userId])

  // Pop-up the upcoming booking once per session.
  useEffect(() => {
    if (!nextBooking) return
    const key = `home-popup-${nextBooking.id}`
    try {
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
    } catch { /* ignore */ }
    setPopup(nextBooking)
  }, [nextBooking?.id])

  const today = dateToStr(new Date())
  const notices = shop.announcements.filter(a => a.active !== false && (!a.until || a.until >= today))
  // Professionals with their own contact info, shown in the contacts area.
  const staffContacts = (shop.staff || []).filter(s => s.active !== false && (s.phone || s.email))

  return (
    <div className="h-full overflow-y-auto pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-10">
      {/* ── Hero ── */}
      <section className="relative h-[62vh] min-h-[420px] max-h-[640px] overflow-hidden">
        <HeroMedia key={hero.url} item={hero} />
        <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/30 to-[rgb(var(--color-bg))]" />
        <div className="absolute inset-0 barber-stripes opacity-20 mix-blend-overlay" />
        <div className="relative h-full max-w-6xl mx-auto px-5 md:px-10 flex flex-col items-center md:items-start justify-end pb-10 text-center md:text-left">
          <div className="rise-in">
            <ShopLogo url={shop.logoUrl} className="w-28 h-32 md:w-32 md:h-36 shadow-2xl mx-auto md:mx-0" />
          </div>
          <h1 className="rise-in font-display text-5xl md:text-7xl text-white mt-5 leading-none drop-shadow-lg" style={{ animationDelay: '80ms' }}>
            {shop.heroTitle}
          </h1>
          {shop.heroTagline && (
            <p className="rise-in text-white/75 text-sm md:text-base mt-2 max-w-md whitespace-pre-line" style={{ animationDelay: '140ms' }}>
              {shop.heroTagline}
            </p>
          )}
          {!isBarber && (
            <div className="rise-in mt-6 flex flex-col sm:flex-row gap-3 w-full sm:w-auto" style={{ animationDelay: '200ms' }}>
              <button
                onClick={() => navigate('/marcar')}
                className="px-8 py-4 rounded-2xl bg-primary text-black font-bold text-sm hover:bg-primary/90 transition-colors flex items-center justify-center gap-2 min-h-[52px] shadow-lg shadow-primary/20"
              >
                <CalendarPlus className="w-5 h-5" /> Marcar agora
              </button>
              {signedIn && (
                <button
                  onClick={() => navigate('/minhas')}
                  className="px-6 py-4 rounded-2xl border border-white/25 bg-black/30 backdrop-blur text-white font-semibold text-sm hover:bg-black/50 transition-colors min-h-[52px]"
                >
                  As minhas marcações
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 md:px-10 space-y-10 -mt-2">
        {/* ── Barber announcements ── */}
        {notices.length > 0 && (
          <section className="space-y-3">
            {notices.map((a, i) => (
              <div
                key={a.id}
                className="rise-in rounded-3xl border border-primary/40 bg-gradient-to-br from-primary/15 to-primary/[0.04] p-5 flex gap-4"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <div className="w-11 h-11 rounded-2xl bg-primary flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5 text-black" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] uppercase tracking-[0.2em] text-primary font-semibold">Aviso</div>
                  {a.title && <div className="font-semibold text-secondary mt-0.5">{a.title}</div>}
                  {a.text && <div className="text-sm text-secondary/70 mt-1 whitespace-pre-line break-words">{a.text}</div>}
                </div>
              </div>
            ))}
          </section>
        )}

        {/* ── Next booking card ── */}
        {nextBooking && (
          <button
            onClick={() => setPopup(nextBooking)}
            className="rise-in w-full text-left rounded-3xl border border-primary/40 bg-primary/10 p-5 flex items-center gap-4 hover:bg-primary/15 transition-colors"
          >
            <div className="w-12 h-12 rounded-2xl bg-primary flex items-center justify-center shrink-0">
              <CalendarCheck2 className="w-6 h-6 text-black" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] uppercase tracking-[0.2em] text-primary font-semibold">A tua próxima marcação</div>
              <div className="font-semibold text-secondary truncate mt-0.5">{nextBooking.serviceName}</div>
              <div className="text-sm text-secondary/60">{formatDayLong(nextBooking.date)} · {nextBooking.startLabel}</div>
            </div>
            <ChevronRight className="w-5 h-5 text-primary shrink-0" />
          </button>
        )}

        {/* ── Services ── */}
        <section>
          <SectionTitle>Serviços</SectionTitle>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {services.map((s, i) => {
              const inner = (
                <>
                  <Scissors className="w-5 h-5 text-primary" />
                  <div className="mt-3 font-semibold text-secondary">{s.name}</div>
                  <div className="mt-1 flex items-end justify-between">
                    <span className="font-display text-3xl text-primary leading-none">{euros(s.price)}</span>
                    <span className="text-[11px] text-secondary/40 flex items-center gap-1"><Clock className="w-3 h-3" /> {durationLabel(s.durationMin)}</span>
                  </div>
                </>
              )
              return isBarber ? (
                <div key={s.id} className="rise-in rounded-2xl border border-white/10 bg-white/[0.03] p-5" style={{ animationDelay: `${i * 50}ms` }}>
                  {inner}
                </div>
              ) : (
                <Link key={s.id} to="/marcar" className="rise-in group rounded-2xl border border-white/10 bg-white/[0.03] p-5 hover:border-primary/50 hover:bg-white/[0.06] transition-all" style={{ animationDelay: `${i * 50}ms` }}>
                  {inner}
                </Link>
              )
            })}
          </div>
        </section>

        {/* ── Gallery ── */}
        {gallery.length > 0 && (
          <section>
            <SectionTitle>Galeria</SectionTitle>
            <div className="mt-4 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 md:gap-3">
              {gallery.map((m, i) => (
                <button
                  key={m.id || m.url}
                  onClick={() => setViewer(m)}
                  className={`relative overflow-hidden rounded-2xl bg-white/5 group ${i === 0 ? 'col-span-2 row-span-2 aspect-square' : 'aspect-square'}`}
                >
                  <Thumb item={m} />
                  {m.type === 'video' && (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-12 h-12 rounded-full bg-black/60 flex items-center justify-center">
                        <Play className="w-5 h-5 text-white ml-0.5" />
                      </div>
                    </div>
                  )}
                </button>
              ))}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* ── Hours ── */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 md:p-6">
            <SectionTitle>Horário</SectionTitle>
            <div className="mt-4 divide-y divide-white/5">
              {WEEK_ORDER.map(dow => {
                const isToday = new Date().getDay() === dow
                // Today's special-date override (e.g. Christmas) replaces the normal line.
                const todaySp = isToday ? (hours.specialDays || []).find(s => s.date === dateToStr(new Date())) : null
                const d = todaySp || hours.days[dow]
                return (
                  <div key={dow} className={`flex justify-between py-2.5 text-sm ${isToday ? 'text-primary font-semibold' : 'text-secondary/75'}`}>
                    <span>{WEEKDAY_NAMES[dow]}{isToday && ' · hoje'}</span>
                    <span>{d?.closed ? 'Fechado' : `${minToHHMM(d.open)} – ${minToHHMM(d.close)}`}{todaySp && ' *'}</span>
                  </div>
                )
              })}
            </div>
            {(() => {
              const from = dateToStr(new Date())
              const to = dateToStr(addDays(new Date(), 30))
              const soon = (hours.specialDays || [])
                .filter(s => s.date >= from && s.date <= to)
                .sort((a, b) => a.date.localeCompare(b.date))
              if (soon.length === 0) return null
              return (
                <div className="mt-4 rounded-2xl border border-primary/30 bg-primary/[0.06] p-3">
                  <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-primary">Horários especiais</div>
                  <div className="mt-2 space-y-1.5">
                    {soon.map(s => (
                      <div key={s.id} className="flex justify-between gap-3 text-xs text-secondary/80">
                        <span className="min-w-0 truncate">{s.label} · {formatDayLong(s.date)}</span>
                        <span className="shrink-0">{s.closed ? 'Fechado' : `${minToHHMM(s.open)} – ${minToHHMM(s.close)}`}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}
          </section>

          {/* ── Contacts / payments (no heading — just the info) ── */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 md:p-6">
            <div className="space-y-3 text-sm">
              {shop.contacts.phone && (
                <a href={`tel:${shop.contacts.phone.replace(/\s/g, '')}`} className="flex items-center gap-3 text-secondary/85 hover:text-primary transition-colors">
                  <span className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center"><Phone className="w-4 h-4 text-primary" /></span>
                  {shop.contacts.phone}
                </a>
              )}
              {shop.contacts.email && (
                <a href={`mailto:${shop.contacts.email}`} className="flex items-center gap-3 text-secondary/85 hover:text-primary transition-colors break-all">
                  <span className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0"><Mail className="w-4 h-4 text-primary" /></span>
                  {shop.contacts.email}
                </a>
              )}
              {shop.contacts.address && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.contacts.address)}`}
                  target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-3 text-secondary/85 hover:text-primary transition-colors"
                >
                  <span className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0"><MapPin className="w-4 h-4 text-primary" /></span>
                  {shop.contacts.address}
                </a>
              )}

              {staffContacts.length > 0 && (
                <div className="pt-2">
                  <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-primary/70 mb-2">Profissionais</div>
                  <div className="space-y-3">
                    {staffContacts.map(b => (
                      <div key={b.id} className="space-y-1">
                        <div className="text-sm font-semibold text-secondary">{b.name}</div>
                        {b.phone && (
                          <a href={`tel:${b.phone.replace(/\s/g, '')}`} className="flex items-center gap-3 text-secondary/85 hover:text-primary transition-colors">
                            <span className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"><Phone className="w-3.5 h-3.5 text-primary" /></span>
                            {b.phone}
                          </a>
                        )}
                        {b.email && (
                          <a href={`mailto:${b.email}`} className="flex items-center gap-3 text-secondary/85 hover:text-primary transition-colors break-all">
                            <span className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"><Mail className="w-3.5 h-3.5 text-primary" /></span>
                            {b.email}
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {shop.paymentMethods.length > 0 && (
                <div className="pt-2">
                  <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-primary/70 mb-2">Pagamento</div>
                  <div className="flex flex-wrap gap-1.5">
                    {shop.paymentMethods.map(m => (
                      <span key={m} className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5 text-xs text-secondary/80">
                        <CreditCard className="w-3.5 h-3.5 text-primary" /> {m}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {shop.extraInfo && (
                <p className="text-xs text-secondary/60 whitespace-pre-line leading-relaxed">{shop.extraInfo}</p>
              )}

              <div className="flex items-start gap-2 rounded-xl bg-primary/5 border border-primary/20 p-3 text-xs text-secondary/60">
                <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>As marcações fazem-se exclusivamente online nesta app. O barbeiro não responde a pedidos de marcação por mensagem.</span>
              </div>
            </div>
          </section>
        </div>

        {/* ── Final CTA ── */}
        {!isBarber && (
          <div className="rounded-3xl barber-stripes border border-primary/30 p-6 md:p-8 flex flex-col md:flex-row items-center justify-between gap-4 text-center md:text-left">
            <div>
              <div className="font-display text-3xl text-secondary">Pronto para o próximo corte?</div>
              <div className="text-sm text-secondary/55">Escolhe o serviço, o dia e a hora — disponibilidade em tempo real.</div>
            </div>
            <button
              onClick={() => navigate('/marcar')}
              className="px-8 py-3.5 rounded-2xl bg-primary text-black font-bold text-sm hover:bg-primary/90 transition-colors min-h-[48px]"
            >
              Marcar agora
            </button>
          </div>
        )}
      </div>

      {/* ── Upcoming booking pop-up ── */}
      {popup && (
        <div
          className="app-modal fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-5 fade-in"
          onClick={() => setPopup(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-primary/40 bg-[rgb(26_22_19)] overflow-hidden rise-in"
            onClick={e => e.stopPropagation()}
          >
            <div className="barber-stripes px-6 pt-6 pb-5 relative">
              <button onClick={() => setPopup(null)} className="absolute top-3 right-3 w-10 h-10 rounded-xl bg-black/40 flex items-center justify-center text-secondary/70 hover:text-secondary">
                <X className="w-4 h-4" />
              </button>
              <div className="w-12 h-12 rounded-2xl bg-primary flex items-center justify-center">
                <CalendarCheck2 className="w-6 h-6 text-black" />
              </div>
              <div className="mt-3 text-[11px] uppercase tracking-[0.2em] text-primary font-semibold">A tua próxima marcação</div>
              <div className="font-display text-3xl text-secondary leading-tight">{popup.serviceName}</div>
            </div>
            <div className="p-6 space-y-2 text-sm">
              <PRow label="Data" value={formatDayLong(popup.date)} />
              <PRow label="Hora" value={`${popup.startLabel} – ${popup.endLabel}`} />
              <PRow label="Preço" value={popup.priceLabel || euros(popup.price)} />
              {popup.cancelRequested && (
                <div className="text-xs text-amber-300 pt-1">Pedido de cancelamento a aguardar aprovação.</div>
              )}
              <div className="pt-3 flex gap-2">
                <button
                  onClick={() => { setPopup(null); navigate('/minhas') }}
                  className="flex-1 px-4 py-3 rounded-xl bg-primary text-black font-bold text-sm hover:bg-primary/90 min-h-[46px]"
                >
                  Ver detalhes
                </button>
                <button
                  onClick={() => setPopup(null)}
                  className="px-4 py-3 rounded-xl border border-white/15 text-secondary/70 text-sm hover:bg-white/5 min-h-[46px]"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Media viewer ── */}
      {viewer && (
        <div className="app-modal fixed inset-0 z-40 bg-black/95 flex items-center justify-center fade-in" onClick={() => setViewer(null)}>
          <button
            onClick={() => setViewer(null)}
            className="absolute top-[calc(env(safe-area-inset-top,0px)+1rem)] right-4 w-11 h-11 rounded-full bg-white/10 flex items-center justify-center text-white z-10"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="max-w-5xl w-full px-4" onClick={e => e.stopPropagation()}>
            {viewer.type === 'video' ? (
              <video src={viewer.url} controls autoPlay playsInline className="w-full max-h-[80vh] rounded-2xl bg-black" />
            ) : (
              <img src={viewer.url} alt="" className="w-full max-h-[80vh] object-contain rounded-2xl" />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function HeroMedia({ item }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <div className="absolute inset-0 bg-gradient-to-br from-primary/30 via-[rgb(40_30_20)] to-black" />
  if (item.type === 'video') {
    return (
      <video
        src={item.url}
        autoPlay muted loop playsInline
        onError={() => setFailed(true)}
        className="absolute inset-0 w-full h-full object-cover"
      />
    )
  }
  return (
    <img
      src={item.url}
      alt=""
      onError={() => setFailed(true)}
      className="absolute inset-0 w-full h-full object-cover ken-burns"
    />
  )
}

function Thumb({ item }) {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <div className="absolute inset-0 bg-gradient-to-br from-primary/20 to-black flex items-center justify-center">
        <Scissors className="w-6 h-6 text-primary/50" />
      </div>
    )
  }
  return (
    <>
      {!loaded && <div className="absolute inset-0 bg-white/5 animate-pulse" />}
      {item.type === 'video' ? (
        <video
          src={`${item.url}#t=0.5`}
          muted playsInline preload="metadata"
          onLoadedData={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className="absolute inset-0 w-full h-full object-cover"
        />
      ) : (
        <img
          src={item.url}
          alt=""
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
        />
      )}
    </>
  )
}

function SectionTitle({ children }) {
  return (
    <h2 className="font-display text-3xl text-secondary flex items-center gap-3">
      <span className="w-6 h-[3px] bg-primary rounded-full" />
      {children}
    </h2>
  )
}

function PRow({ label, value }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-secondary/45">{label}</span>
      <span className="text-secondary font-medium text-right">{value}</span>
    </div>
  )
}
