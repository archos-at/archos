import 'server-only'
import { formatBoundedDigest, type DigestLineItem } from '@/lib/knowledge/digest-format'
import { maskChatText } from '@/lib/upload-screening/service'
import { inPool } from '@/lib/utils/in-pool'
import { sharedDecisions, type SharedDecision } from './shared-log'

export const DECISION_LOG_HEADER = 'DECISION_LOG v1'
const BLOCK_MAX_CHARS = 2400
const LINE_MAX_CHARS = 240
const MASKED_AT_ONCE = 8
const SHOWN = { unconfirmed: 5, open: 10, confirmed: 40 } as const

const STANDING_TAG: Readonly<Record<keyof typeof SHOWN, string>> = {
  unconfirmed: 'not confirmed, does not hold yet',
  open: 'open question',
  confirmed: 'holds',
}

const partsOf = ({ replacedFor }: SharedDecision): string => `replaced for ${replacedFor.map((part) => part ?? 'a part').join(', ')}`

/** What the project decided, as everybody in it reads it: an internal decision never reaches a prompt others may see. */
export async function buildDecisionLogBlock(projectId: string, organizationId: string): Promise<string> {
  const read = (standing: keyof typeof SHOWN) => sharedDecisions(organizationId, [projectId], { standing, limit: SHOWN[standing] })
  const [waiting, open, holding] = await Promise.all([read('unconfirmed'), read('open'), read('confirmed')])
  const masked = async (text: string): Promise<string> => (await maskChatText(organizationId, text)).text
  const lines = await inPool<SharedDecision, DigestLineItem>([...waiting, ...open, ...holding], MASKED_AT_ONCE, async (decision) => {
    const content = await masked(decision.statement)
    return {
      tags: [
        `No. ${decision.number}`,
        STANDING_TAG[decision.standing as keyof typeof SHOWN],
        ...(decision.topic ? [await masked(decision.topic)] : []),
        ...(decision.appliesTo ? [await masked(`only for ${decision.appliesTo}`)] : []),
        decision.day,
        ...(decision.replacedFor.length > 0 ? [await masked(partsOf(decision))] : []),
      ],
      content: content.length > LINE_MAX_CHARS ? `${content.slice(0, LINE_MAX_CHARS - 1)}…` : content,
    }
  })
  return formatBoundedDigest(DECISION_LOG_HEADER, lines, BLOCK_MAX_CHARS) ?? `${DECISION_LOG_HEADER}\n(nothing recorded yet)`
}
