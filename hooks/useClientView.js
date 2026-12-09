import { useEffect, useState } from 'react'

// "Modo cliente" preview for barbers — a per-device UI preference only
// (which navigation to show), never data.
const KEY = 'cutcal-client-view'
const listeners = new Set()

function read() {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

export function setClientView(on) {
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* ignore */ }
  listeners.forEach(fn => fn(!!on))
}

export function useClientView() {
  const [on, setOn] = useState(read)
  useEffect(() => {
    listeners.add(setOn)
    return () => { listeners.delete(setOn) }
  }, [])
  return on
}
