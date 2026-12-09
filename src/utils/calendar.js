// Calendar helpers — build a Google Calendar link and an .ics file for a booking,
// so the client can drop the appointment into their phone / Google / Outlook agenda.

function esc(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\r?\n/g, '\\n')
}

function pad(n) { return String(n).padStart(2, '0') }

function minToTime(min) {
  const m = Number(min) || 0
  return `${pad(Math.floor(m / 60))}${pad(m % 60)}00`
}

// Floating local wall-clock datetime (no timezone) — shows at the same clock
// time in whatever calendar the client views, matching how the slot was chosen.
export function bookingDateTimes(b) {
  const date = String(b.date || '').replace(/-/g, '')
  return {
    date,
    start: `${date}T${minToTime(b.startMin)}`,
    end: `${date}T${minToTime(b.endMin)}`,
  }
}

export function googleCalendarUrl(b, { location = '' } = {}) {
  const { start, end } = bookingDateTimes(b)
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: b.serviceName || 'Marcação',
    dates: `${start}/${end}`,
    details: `Marcação na Barbearia Sevilha — ${b.serviceName || ''}`,
  })
  if (location) params.set('location', location)
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

function toStamp(d) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}Z`
}

export function buildICS(b, { location = '' } = {}) {
  const { start, end } = bookingDateTimes(b)
  const uid = `cutcal-${b.id || Date.now()}@whacka.app`
  const now = toStamp(new Date())
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CutCal//Barbearia//PT',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${now}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${esc(b.serviceName || 'Marcação')}`,
  ]
  const descParts = ['Marcação na Barbearia Sevilha']
  if (b.priceLabel) descParts.push(`Preço: ${b.priceLabel}`)
  if (b.startLabel && b.endLabel) descParts.push(`Hora: ${b.startLabel} – ${b.endLabel}`)
  lines.push(`DESCRIPTION:${esc(descParts.join(' · '))}`)
  if (location) lines.push(`LOCATION:${esc(location)}`)
  lines.push('END:VEVENT', 'END:VCALENDAR')
  return lines.join('\r\n')
}

// Download the .ics — share sheet on iOS, a direct download elsewhere.
export async function downloadICS(ics, filename = 'marcacao.ics') {
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (isIOS && navigator.canShare) {
    const file = new File([blob], filename, { type: 'text/calendar' })
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] })
        return { ok: true, method: 'share' }
      } catch (e) {
        if (e && e.name === 'AbortError') return { ok: false, method: 'share' }
        // fall through to anchor on any other error
      }
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  return { ok: true, method: 'anchor' }
}
