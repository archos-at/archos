import 'server-only'
import type { ProductFeedback } from '@/lib/db/schema/product-feedback'
import {
  FEEDBACK_TICKET_TAG,
  kindTicketTag,
  NO_CONTACT_TICKET_TAG,
  originTicketTag,
  type PosthogSupportConfig,
} from '@/lib/posthog-support/types'
import type { ProductFeedbackKind } from './types'

export function supportTicketText(
  kind: ProductFeedbackKind,
  reportId: string,
  pagePath: string | null,
  maskedText: string,
  screenshots: { count: number; appOrigin: string | null } = { count: 0, appOrigin: null }
): string {
  const text = `[${kind}] #${reportId}${pagePath ? ` ${pagePath}` : ''}\n${maskedText}`
  return screenshots.count > 0 ? `${text}\n\n${screenshotLine(reportId, screenshots.count, screenshots.appOrigin)}` : text
}

function screenshotLine(reportId: string, count: number, appOrigin: string | null): string {
  const where = appOrigin
    ? `${appOrigin}/app/platform/feedback?report=${encodeURIComponent(reportId)}`
    : 'Platform → Feedback'
  return `📎 ${count} screenshot${count === 1 ? '' : 's'} (kept out of PostHog): ${where}`
}

export function ticketTagsFor(
  report: Pick<ProductFeedback, 'kind' | 'allowContact'>,
  config: Pick<PosthogSupportConfig, 'appOrigin'>
): string[] {
  const origin = originTicketTag(config.appOrigin)
  return [
    FEEDBACK_TICKET_TAG,
    kindTicketTag(report.kind),
    ...(report.allowContact ? [] : [NO_CONTACT_TICKET_TAG]),
    ...(origin ? [origin] : []),
  ]
}
