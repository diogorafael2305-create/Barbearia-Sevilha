import { useEffect, useMemo, useState } from 'react'
import { auth } from '../lib/auth'
import { db } from '../lib/db'
import { social } from '../lib/social'
import { useLiveShared } from '../lib/useLive'
import { DEFAULT_HOURS } from '../utils/time'

// Shared staff group: every admin-scoped row (bookings, clients) is bound to it
// so the barber (app owner) reads all rows, while a client reads only their own.
export const STAFF_GROUP = 'key:cutcal-staff'

// Live services catalog (shared, everyone reads; owner edits).
export function useServices() {
  const { data, loading } = useLiveShared('services', { order: 'order' })
  const services = (data || []).filter(s => s.active !== false && s.archived !== true)
  return { services, loading }
}

// Live holds = busy intervals: bookings' time locks + barber's manual blocks.
export function useHolds() {
  const { data, loading } = useLiveShared('holds', { limit: 500 })
  return { holds: data || [], loading }
}

// Live bookings (server-side visibility: client sees own; owner sees all).
export function useBookings() {
  const { data, loading } = useLiveShared('bookings', { order: 'date', limit: 500 })
  return { bookings: data || [], loading }
}

// Live client roster — one row per registered client (creator-and-admin: the
// client reads their own row, the barber reads every row). Used for the barber's
// customer-management area: profile info, block/unblock and visit history.
export function useClients() {
  const { data, loading } = useLiveShared('clients', { limit: 500 })
  return { clients: data || [], loading }
}

// Shop hours singleton (shared row id 'hours') — per-weekday open/close/closed,
// falling back to sane defaults and normalizing an older single-schedule row.
export function useShopHours() {
  const { data, loading } = useLiveShared('shop', { limit: 5 })
  // 'hours' = the original settings row; 'config' = newer settings bound to the
  // staff group (so any approved barber can edit them). 'config' wins.
  const base = (data || []).find(r => r.id === 'hours')
  const cfg = (data || []).find(r => r.id === 'config')
  const row = base || cfg ? { ...(base || {}), ...(cfg || {}) } : null

  let days
  if (row?.days && Array.isArray(row.days) && row.days.length === 7) {
    days = row.days.map((d, i) => ({
      open: typeof d?.open === 'number' ? d.open : DEFAULT_HOURS.days[i].open,
      close: typeof d?.close === 'number' ? d.close : DEFAULT_HOURS.days[i].close,
      closed: !!d?.closed,
      ...(d?.lunch ? { lunch: d.lunch } : {}),
      ...(d?.dinner ? { dinner: d.dinner } : {}),
    }))
  } else if (row) {
    // Back-compat: an older single global schedule (openMin/closeMin/closedDays).
    const closedDays = Array.isArray(row.closedDays) ? row.closedDays : []
    days = DEFAULT_HOURS.days.map((d, i) => ({
      open: row.openMin ?? d.open,
      close: row.closeMin ?? d.close,
      closed: closedDays.includes(i),
    }))
  } else {
    days = DEFAULT_HOURS.days
  }

  const hours = {
    stepMin: row?.stepMin ?? DEFAULT_HOURS.stepMin,
    blockMin: row?.blockMin ?? DEFAULT_HOURS.blockMin,
    days,
    // Date-specific overrides (Christmas, holidays…) — win over the weekly schedule.
    specialDays: Array.isArray(row?.specialDays) ? row.specialDays.filter(s => s?.id && s?.date) : [],
  }

  // Barber's payment + contact + vacation config (same shared 'shop' row).
  const shop = {
    mbway: row?.mbway || '',
    contacts: {
      phone: row?.contacts?.phone || '',
      email: row?.contacts?.email || '',
      address: row?.contacts?.address || '',
    },
    vacations: Array.isArray(row?.vacations) ? row.vacations : [],
    // Home page branding — logo + photo/video gallery (first item = hero).
    logoUrl: row?.logoUrl || '',
    // Home page background (hero). Empty = abstract example image.
    heroBgUrl: row?.heroBgUrl || '',
    media: Array.isArray(row?.media) ? row.media.filter(m => m?.url) : [],
    // Gallery section is hidden until the barber turns it on.
    showGallery: row?.showGallery === true,
    // Editable text under the logo on the home page.
    heroTitle: typeof row?.heroTitle === 'string' && row.heroTitle.trim() ? row.heroTitle : 'Barbearia Sevilha',
    heroTagline: typeof row?.heroTagline === 'string' ? row.heroTagline : 'Cortes clássicos e barba à navalha. Marca online em segundos.',
    // Barber announcements ("Avisos") shown on the home page.
    announcements: Array.isArray(row?.announcements) ? row.announcements.filter(a => a?.id && (a.title || a.text)) : [],
    // Staff / barbers roster — each can have their own schedule. Empty = one
    // implicit default barber.
    staff: Array.isArray(row?.staff) ? row.staff.filter(s => s?.id) : [],
    // Payment methods shown in the contacts area (MbWay, dinheiro, multibanco…).
    paymentMethods: Array.isArray(row?.paymentMethods) ? row.paymentMethods.filter(p => typeof p === 'string' && p.trim()) : [],
    // Extra free-text info shown alongside the contacts.
    extraInfo: typeof row?.extraInfo === 'string' ? row.extraInfo : '',
    // Reminder job id (daily email on the day of a booking) — set by the owner.
    reminderJobId: typeof row?.reminderJobId === 'string' ? row.reminderJobId : '',
    // Last bookable date ('YYYY-MM-DD') for the implicit single barber. Each
    // staff member has their own `bookingUntil` instead.
    bookingUntil: typeof row?.bookingUntil === 'string' ? row.bookingUntil : '',
  }

  return { hours, shop, row, loading }
}

// Save barber settings (hours, contacts, home page…) — bound to the staff group
// so every approved barber (group admin) can edit them, not only the app owner.
export async function saveShopConfig(patch) {
  return db.upsertShared('shop', patch, 'config', { groupId: STAFF_GROUP })
}

// The active staff/barber roster. Empty → one implicit "default" barber, so the
// booking flow still works before the barber adds anyone.
export function getStaff(shop) {
  const list = (shop?.staff || []).filter(s => s.active !== false && s?.name)
  if (list.length === 0) return [{ id: 'default', name: 'Barbeiro', active: true }]
  return list.map(s => ({ ...s, id: s.id || 'default' }))
}

// Last date clients may book with this professional ('' = no limit).
export function bookingLimitFor(shop, member) {
  if (!member) return ''
  if (member.id === 'default' && !(shop?.staff || []).some(s => s.id === 'default')) return shop?.bookingUntil || ''
  return typeof member.bookingUntil === 'string' ? member.bookingUntil : ''
}

// Save the booking limit for one professional ('' removes it).
export async function saveBookingLimit(shop, memberId, dateStr) {
  const list = shop?.staff || []
  if (!list.some(s => s.id === memberId)) return saveShopConfig({ bookingUntil: dateStr || '' })
  return saveShopConfig({ staff: list.map(s => (s.id === memberId ? { ...s, bookingUntil: dateStr || '' } : s)) })
}

// Resolve ONE barber's hours: the barber's own schedule (if set) wins over the
// shop's normal schedule. Returns a full `hours`-shaped object for time helpers.
export function barberHours(hours, member) {
  if (!member) return hours
  const ownDays = Array.isArray(member.days) && member.days.length === 7 ? member.days : null
  const ownSpecial = Array.isArray(member.specialDays) ? member.specialDays : null
  if (!ownDays && !ownSpecial) return hours
  return {
    ...hours,
    days: ownDays ? ownDays.map((d, i) => ({
      open: typeof d?.open === 'number' ? d.open : hours.days[i].open,
      close: typeof d?.close === 'number' ? d.close : hours.days[i].close,
      closed: !!d?.closed,
      ...(d?.lunch ? { lunch: d.lunch } : {}),
      ...(d?.dinner ? { dinner: d.dinner } : {}),
    })) : hours.days,
    // The shop's special days (holidays…) apply ONLY to barbers using the shop's
    // normal schedule. A barber with their own schedule uses only their own special days.
    specialDays: ownDays
      ? (ownSpecial || [])
      : ownSpecial
        ? [...ownSpecial, ...(hours.specialDays || []).filter(g => !ownSpecial.some(o => o.date === g.date))]
        : hours.specialDays,
  }
}

// ── Barber access: the app owner OR an approved barber (staff group admin) ──
let barberState = { key: null, value: false }
const barberListeners = new Set()

async function computeBarber() {
  const user = auth.getCurrentUser()
  const key = user?.id || null
  let value = false
  if (auth.isAuthenticated() && user?.id) {
    if (auth.isAppOwner()) value = true
    else {
      try { value = await social.canAdmin(STAFF_GROUP) } catch { value = false }
    }
  }
  barberState = { key, value }
  barberListeners.forEach(fn => fn(value))
  return value
}

// Re-check (e.g. right after the owner approves a barber).
export function refreshBarber() { return computeBarber() }

// Is the signed-in person the owner (builder) of the app?
export function useIsOwner() {
  const [isOwner, setIsOwner] = useState(() => auth.isAppOwner())
  useEffect(() => auth.onAuthChange(() => setIsOwner(auth.isAppOwner())), [])
  return isOwner
}

// Barber state — reactive to sign-in changes and to approvals.
export function useIsBarber() {
  const [isBarber, setIsBarber] = useState(() => {
    if (auth.isAppOwner()) return true
    const uid = auth.getCurrentUser()?.id || null
    return barberState.key === uid ? barberState.value : false
  })
  useEffect(() => {
    barberListeners.add(setIsBarber)
    const uid = auth.getCurrentUser()?.id || null
    if (barberState.key !== uid || !uid) computeBarber()
    const off = auth.onAuthChange(() => computeBarber())
    return () => {
      barberListeners.delete(setIsBarber)
      if (typeof off === 'function') off()
    }
  }, [])
  return isBarber
}

// Signed-in person's role in the shop: 'owner' (app builder), 'chefe' (head
// barber — sees every booking), 'barber' (sees only their own bookings), or
// null (not a barber). A barber is matched to a staff member by email — the
// same email entered in Config → Equipa, and used for booking notifications.
export function useMyRole() {
  const isOwner = useIsOwner()
  const isBarber = useIsBarber()
  const { shop } = useShopHours()
  const [user, setUser] = useState(() => auth.getCurrentUser())
  useEffect(() => auth.onAuthChange(setUser), [])

  const myStaff = useMemo(() => {
    if (isOwner || !isBarber || !auth.isAuthenticated() || !user) return null
    const email = String(user.email || '').toLowerCase()
    if (!email) return null
    const list = getStaff(shop)
    return list.find(s => s.email && String(s.email).toLowerCase() === email) || null
  }, [shop, user, isOwner, isBarber])

  const isChefe = !!myStaff?.chefe
  // An approved barber with no matching staff member keeps the previous
  // "see everything" behaviour (safe fallback while the owner links emails).
  const role = !isBarber ? null : isOwner ? 'owner' : (myStaff ? (isChefe ? 'chefe' : 'barber') : 'chefe')

  return { role, isOwner, isChefe, myStaff, myStaffId: myStaff?.id || null, isBarber }
}

// Access requests from people who opened the private barber link.
export function useBarberRequests() {
  const { data, loading } = useLiveShared('barberRequests', { limit: 50 })
  return { requests: data || [], loading }
}

// The signed-in client's profile (private, id 'me').
export async function loadProfile() {
  if (!auth.isAuthenticated()) return null
  return db.get('profiles', 'me')
}

// Keep the shared client roster row in sync (best-effort — never blocks a booking).
async function syncRoster({ name, phone, birthDate }) {
  const user = auth.getCurrentUser()
  if (!user?.id) return
  try {
    await db.upsertShared('clients', {
      name,
      phone,
      birthDate,
      email: user?.email || '',
      userId: user.id,
    }, user.id, { groupId: STAFF_GROUP, visibleTo: 'creator-and-admin' })
  } catch { /* ignore */ }
}

// Save the client's profile AND keep the shared client roster in sync, so the
// barber can see every registered customer (name, phone, email, birth date) in
// the management area — including people who signed up but haven't booked yet.
export async function saveProfile({ name, phone, birthDate }) {
  const user = auth.getCurrentUser()
  await db.upsert('profiles', {
    name,
    phone,
    birthDate,
    email: user?.email || '',
  }, 'me')
  await syncRoster({ name, phone, birthDate })
}

// Refresh the roster row for a client who already has a complete profile (so
// returning customers who skip the profile form still appear in the roster).
export async function syncClientRoster(profile) {
  if (profile) await syncRoster(profile)
}

// Read the signed-in client's own roster row (creator sees their own). Used to
// enforce the barber's block list at booking time.
export async function loadMyClientRow() {
  if (!auth.isAuthenticated()) return null
  const user = auth.getCurrentUser()
  if (!user?.id) return null
  try { return await db.getShared('clients', user.id) } catch { return null }
}
