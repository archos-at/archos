import { ANALYTICS_READY_EVENT } from '../../runtime/web-analytics.mjs'
import { ctaSeenReporter } from '../lib/cta-seen'

type Analytics = { __loaded?: boolean; capture: (event: string, properties: Record<string, string>) => void }

const AREA = 'data-ph-capture-attribute-cta-area'
const LABEL = 'data-ph-capture-attribute-cta-label'

const reporter = ctaSeenReporter()
const inView = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue
    inView.unobserve(target)
    reporter.seen({ area: target.getAttribute(AREA) ?? '', label: target.getAttribute(LABEL) ?? '' })
  }
}, { threshold: 1 })
// The header stands on every page view, so the page view already counts it.
document.querySelectorAll(`[${AREA}]:not([${AREA}="header"])`).forEach((cta) => inView.observe(cta))

const ready = (): void => {
  const { posthog } = window as { posthog?: Analytics }
  if (posthog?.__loaded) reporter.ready((event, properties) => posthog.capture(event, properties))
}
addEventListener(ANALYTICS_READY_EVENT, ready)
ready()
