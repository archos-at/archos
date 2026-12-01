import 'server-only'
import { randomUUID } from 'node:crypto'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { ProductFeedback } from '@/lib/db/schema/product-feedback'
import { getOrganizationDisplayName } from '@/lib/organizations/service'
import { openFeedbackTicket } from '@/lib/posthog-support/client'
import type { PosthogSupportConfig } from '@/lib/posthog-support/types'
import { maskChatText } from '@/lib/upload-screening/service'
import { announceProductFeedback } from './announce'
import { insertProductFeedback, setProductFeedbackScreenshots, setProductFeedbackTicket } from './repository'
import { storeScreenshots, type ScreenshotUpload } from './screenshots'
import { announceToSupport } from './support-analytics'
import { supportConfig } from './support-config'
import { supportTicketText, ticketTagsFor } from './ticket-content'
import type { SubmitProductFeedbackInput, SubmittedProductFeedbackView } from './types'

async function openTicketFor(
  session: AuthorizedSession,
  report: ProductFeedback,
  input: SubmitProductFeedbackInput,
  config: PosthogSupportConfig
): Promise<void> {
  try {
    const masked = (await maskChatText(session.organizationId, input.message)).text
    const widgetSessionId = randomUUID()
    const ticketId = await openFeedbackTicket(config, {
      message: supportTicketText(report.kind, report.id, report.pagePath, masked, {
        count: report.screenshots.length,
        appOrigin: config.appOrigin,
      }),
      distinctId: session.userId,
      widgetSessionId,
      sessionId: input.posthog.sessionId,
      tags: ticketTagsFor(report, config),
    })
    await setProductFeedbackTicket(report.id, ticketId, widgetSessionId)
    announceToSupport('product_feedback_ticket_opened', session, report, ticketId)
  } catch (error) {
    console.error(`[product-feedback] report ${report.id} stored, but no Support ticket opened:`, error)
  }
}

async function attachScreenshots(report: ProductFeedback, uploads: readonly ScreenshotUpload[]): Promise<ProductFeedback> {
  if (uploads.length === 0) return report
  try {
    const screenshots = await storeScreenshots(report.organizationId, report.id, uploads)
    await setProductFeedbackScreenshots(report.id, screenshots)
    return { ...report, screenshots }
  } catch (error) {
    console.error(`[product-feedback] report ${report.id} stored, but its screenshots were not:`, error)
    return report
  }
}

export async function submitProductFeedback(
  session: AuthorizedSession,
  input: SubmitProductFeedbackInput,
  uploads: readonly ScreenshotUpload[] = []
): Promise<SubmittedProductFeedbackView> {
  const inserted = await insertProductFeedback({
    organizationId: session.organizationId,
    userId: session.userId,
    userName: session.name,
    userEmail: session.email || null,
    kind: input.kind,
    message: input.message,
    pagePath: input.pagePath ?? null,
    context: input.context,
    allowContact: input.allowContact,
  })
  const report = await attachScreenshots(inserted, uploads)

  await announceProductFeedback(report, await getOrganizationDisplayName(session.organizationId))

  const config = supportConfig()
  if (config) await openTicketFor(session, report, input, config)

  return {
    id: report.id,
    kind: report.kind,
    createdAt: report.createdAt.toISOString(),
    screenshots: report.screenshots.length,
  }
}
