export interface CallToAction {
  area: string
  label: string
}

type Capture = (event: 'cta_seen', properties: Record<'cta-area' | 'cta-label', string>) => void

/** Reports each call to action once per page view, and keeps those seen before analytics has loaded. */
export function ctaSeenReporter() {
  const told = new Set<string>()
  const waiting: CallToAction[] = []
  let capture: Capture | null = null
  const send = ({ area, label }: CallToAction): void => capture?.('cta_seen', { 'cta-area': area, 'cta-label': label })
  return {
    seen(cta: CallToAction): void {
      const key = `${cta.area}/${cta.label}`
      if (told.has(key)) return
      told.add(key)
      if (capture) send(cta)
      else waiting.push(cta)
    },
    ready(to: Capture): void {
      capture = to
      waiting.splice(0).forEach(send)
    },
  }
}
