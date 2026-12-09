import { useEffect, useRef, useState } from 'react'
import { HashRouter, Routes, Route, NavLink, useLocation, Navigate, Link, useNavigate } from 'react-router-dom'
import { Home as HomeIcon, CalendarPlus, TicketCheck, LayoutGrid, Settings, Users, LogIn, LogOut, UserRound, Scissors, Eye, ArrowLeft } from 'lucide-react'
import { auth } from './lib/auth'
import Home from './pages/Home'
import Book from './pages/Book'
import MyBookings from './pages/MyBookings'
import BarberPanel from './pages/BarberPanel'
import BarberSettings from './pages/BarberSettings'
import BarberAccess from './pages/BarberAccess'
import Clients from './pages/Clients'
import ShopLogo, { SHOP_NAME } from './components/ShopLogo'
import { useMyRole, useShopHours } from './hooks/useShopData'
import { useClientView, setClientView } from './hooks/useClientView'

function ScrollReset({ scrollRef }) {
  const { pathname } = useLocation()
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [pathname])
  return null
}

const CLIENT_TABS = [
  { to: '/', label: 'Início', icon: HomeIcon, end: true },
  { to: '/marcar', label: 'Marcar', icon: CalendarPlus },
  { to: '/minhas', label: 'Marcações', icon: TicketCheck },
]

function useSignedIn() {
  const [signedIn, setSignedIn] = useState(() => auth.isAuthenticated())
  useEffect(() => auth.onAuthChange(() => setSignedIn(auth.isAuthenticated())), [])
  return signedIn
}

// Client account zone: "Entrar" when signed out, the account sheet (with
// Terminar sessão built in) when signed in. Barbers get their own zone instead.
function AccountZone({ isBarber, clientView, compact }) {
  const signedIn = useSignedIn()
  const navigate = useNavigate()

  // Barber previewing the app as a client: one clear way back to the panel.
  if (isBarber && clientView) {
    return (
      <div className={`flex items-center gap-2 ${compact ? '' : 'w-full flex-col items-stretch'}`}>
        {!compact && (
          <span className="flex items-center justify-center gap-1.5 rounded-full bg-sky-500/15 border border-sky-400/40 text-sky-200 text-[11px] font-bold px-3 py-1.5">
            <Eye className="w-3.5 h-3.5" /> A ver como cliente
          </span>
        )}
        <button
          onClick={() => { setClientView(false); navigate('/painel') }}
          className="shrink-0 flex items-center justify-center gap-1.5 rounded-full bg-primary text-black hover:bg-primary/90 text-[11px] font-bold px-3 py-1.5 min-h-[36px]"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Voltar ao painel
        </button>
      </div>
    )
  }

  if (isBarber) {
    return (
      <div className={`flex items-center gap-2 ${compact ? '' : 'w-full'}`}>
        <span className={`flex items-center gap-1.5 rounded-full bg-primary/15 border border-primary/40 text-primary text-[11px] font-bold px-3 py-1.5 ${compact ? '' : 'flex-1'}`}>
          <Scissors className="w-3.5 h-3.5" /> Modo barbeiro
        </span>
        <button
          onClick={() => {
            if (!window.confirm('Terminar a sessão de barbeiro neste dispositivo?')) return
            auth.signOut()
            navigate('/', { replace: true })
          }}
          className="shrink-0 flex items-center gap-1.5 rounded-full border border-white/15 text-secondary/70 hover:text-secondary hover:bg-white/5 text-[11px] font-semibold px-3 py-1.5 min-h-[36px]"
        >
          <LogOut className="w-3.5 h-3.5" /> Sair
        </button>
      </div>
    )
  }

  return (
    <button
      onClick={() => auth.signIn()}
      className={`flex items-center justify-center gap-1.5 rounded-full text-xs font-semibold px-4 py-2 min-h-[40px] transition-colors ${
        signedIn
          ? 'border border-white/15 text-secondary/80 hover:bg-white/5'
          : 'bg-primary text-black hover:bg-primary/90'
      } ${compact ? '' : 'w-full'}`}
    >
      {signedIn ? <UserRound className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
      {signedIn ? 'A minha conta' : 'Entrar'}
    </button>
  )
}

export default function App() {
  const scrollRef = useRef(null)
  const { role, isBarber } = useMyRole()
  const { shop } = useShopHours()
  const clientView = useClientView()
  const isManager = role === 'owner' || role === 'chefe'
  const barberMode = isBarber && !clientView

  const tabs = barberMode
    ? [
        { to: '/', label: 'Início', icon: HomeIcon, end: true },
        { to: '/painel', label: 'Painel', icon: LayoutGrid, end: true },
        ...(isManager
          ? [
              { to: '/clientes', label: 'Clientes', icon: Users },
              { to: '/painel/config', label: 'Config', icon: Settings },
            ]
          : []),
      ]
    : CLIENT_TABS

  return (
    <HashRouter>
      <div className="h-full flex bg-[rgb(var(--color-bg))] text-secondary font-body">
        {/* Sidebar — desktop */}
        <aside className="hidden md:flex md:w-64 shrink-0 flex-col border-r border-white/10 pt-[env(safe-area-inset-top,0px)]">
          <Link to="/" className="px-6 pt-8 pb-6 flex items-center gap-3 group">
            <ShopLogo url={shop.logoUrl} className="w-12 h-14" />
            <div>
              <div className="font-display text-2xl leading-none text-secondary group-hover:text-primary transition-colors">Barbearia</div>
              <div className="font-display text-2xl leading-none text-primary">Sevilha</div>
            </div>
          </Link>
          <nav className="flex-1 px-3 space-y-1">
            {tabs.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={!!end}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-primary/15 text-primary border border-primary/30'
                      : 'text-secondary/60 hover:text-secondary hover:bg-white/5 border border-transparent'
                  }`
                }
              >
                <Icon className="w-5 h-5" />
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="px-4 py-4 border-t border-white/5">
            <AccountZone isBarber={isBarber} clientView={clientView} />
          </div>
        </aside>

        {/* Main column */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {/* Mobile header */}
          <header className="md:hidden shrink-0 bg-[rgb(var(--color-bg))] border-b border-white/10 pt-[env(safe-area-inset-top,0px)] relative z-20">
            <div className="px-4 py-2.5 flex items-center gap-3">
              <Link to="/" className="flex items-center gap-3 min-w-0 flex-1">
                <ShopLogo url={shop.logoUrl} className="w-9 h-11 shrink-0" />
                <div className={`font-display leading-none truncate ${isBarber ? 'text-xl' : 'text-2xl'}`}>
                  Barbearia <span className="text-primary">Sevilha</span>
                </div>
              </Link>
              <AccountZone isBarber={isBarber} clientView={clientView} compact />
            </div>
          </header>

          <main ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto">
            <ScrollReset scrollRef={scrollRef} />
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/marcar/*" element={<Book />} />
              <Route path="/minhas" element={<MyBookings />} />
              <Route path="/painel" element={isBarber ? <BarberPanel /> : <Navigate to="/" replace />} />
              <Route path="/painel/config" element={isManager ? <BarberSettings /> : <Navigate to="/" replace />} />
              <Route path="/clientes" element={isManager ? <Clients /> : <Navigate to="/" replace />} />
              {/* Hidden, unlinked route — only the barber has this URL. */}
              <Route path="/acesso-barbeiro" element={<BarberAccess />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>

        {/* Bottom tab bar — mobile (hidden automatically while a sheet/pop-up is open) */}
        <nav
          aria-label={SHOP_NAME}
          className="tab-bar md:hidden fixed bottom-0 left-0 right-0 z-20 bg-[rgb(20_17_14/0.97)] backdrop-blur border-t border-white/10 pb-[env(safe-area-inset-bottom,0px)]"
        >
          <div className="flex">
            {tabs.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={!!end}
                className={({ isActive }) =>
                  `flex-1 min-w-0 flex flex-col items-center gap-1 py-2.5 min-h-[56px] text-[10px] font-medium transition-colors ${
                    isActive ? 'text-primary' : 'text-secondary/45'
                  }`
                }
              >
                <Icon className="w-5 h-5" />
                <span className="truncate max-w-full px-0.5">{label}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
    </HashRouter>
  )
}
