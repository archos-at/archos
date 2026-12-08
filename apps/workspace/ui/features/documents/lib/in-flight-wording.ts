import type { Translator } from '@/i18n/translate'
import type { InFlight } from '@/lib/documents/in-flight'

export function inFlightLabel(inFlight: InFlight | null | undefined, t: Translator): string | null {
  switch (inFlight?.stage) {
    case 'queued':
      return t('status.queued')
    case 'waiting':
      return t('status.waiting', { reason: t(`status.waitingFor.${inFlight.waitingFor}`) })
    default:
      return null
  }
}

export function waitingDetail(inFlight: InFlight | null | undefined, t: Translator, locale: string): string | null {
  if (inFlight?.stage !== 'waiting') return null
  const retry = retryAtLine(inFlight, t, locale)
  const reason = t(`status.waitingFor.${inFlight.waitingFor}`)
  return retry ? `${reason} · ${retry}` : reason
}

export function retryAtLine(inFlight: InFlight | null | undefined, t: Translator, locale: string): string | null {
  if (inFlight?.stage !== 'waiting') return null
  const at = new Date(inFlight.retryAt)
  if (Number.isNaN(at.getTime())) return null
  return t('status.retryAt', { time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(at) })
}
