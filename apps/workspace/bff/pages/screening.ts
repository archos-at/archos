import 'server-only'
import { chatScreeningRules, maskText, type MaskedText } from '@/lib/upload-screening/content-screen'
import { gatePolicy } from '@/lib/upload-screening/service'
import type { PageHold } from './page-wire'

async function screened(organizationId: string, markdown: string): Promise<MaskedText> {
  return maskText(markdown, chatScreeningRules(await gatePolicy(organizationId)))
}

export async function holdsOn(organizationId: string, markdown: string): Promise<PageHold[]> {
  const { findings } = await screened(organizationId, markdown)
  return findings.map(({ kind, term }) => (term ? { kind, term } : { kind }))
}

export async function maskedForAgent(organizationId: string, markdown: string): Promise<string> {
  return (await screened(organizationId, markdown)).text
}
