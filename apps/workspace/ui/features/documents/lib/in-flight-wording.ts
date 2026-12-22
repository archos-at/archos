import type { Translator } from '@/i18n/translate'
import type { InFlight } from '@/lib/documents/in-flight'

export function inFlightLabel(inFlight: InFlight | null | undefined, t: Translator): string | null {
  switch (inFlight?.stage) {
    case 'queued':
      return t('status.queued')
    case 'waiting':
      return t('status.waiting', { reason: t(`status.waitingFor.${inFlight.waitingFor}`) })
    case 'reading':
      return inFlight.findable ? t('status.findable') : null
    case 'model-read':
      return t('status.modelRead')
    default:
      return null
  }
}

export function isFindable(inFlight: InFlight | null | undefined): boolean {
  return inFlight?.stage === 'reading' && inFlight.findable
}

/** The building can be opened and asked about; only its text is not searchable yet, which asks nothing of anybody. */
export function isModelRead(inFlight: InFlight | null | undefined): boolean {
  return inFlight?.stage === 'model-read'
}

export function waitsItsTurn(inFlight: InFlight | null | undefined): boolean {
  return inFlight?.stage === 'queued' || inFlight?.stage === 'waiting'
}

export function findableDetail(inFlight: InFlight | null | undefined, t: Translator): string | null {
  return isFindable(inFlight) ? t('status.findableDetail') : null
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
