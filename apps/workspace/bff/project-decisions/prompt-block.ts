import 'server-only'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { formatBoundedDigest, type DigestLineItem } from '@/lib/knowledge/digest-format'
import { maskChatText } from '@/lib/upload-screening/service'
import { inPool } from '@/lib/utils/in-pool'
import { isOrgFeatureEnabled } from '@/lib/workos/feature-flags'
import { countDecisions, listDecisionFolders } from './repository'
import { sharedDecisions, type SharedDecision } from './shared-log'

export const DECISION_LOG_HEADER = 'DECISION_LOG v2'
const FOLDERS_MAX_CHARS = 450
const HOLDING_MAX_CHARS = 1100
const WAITING_MAX_CHARS = 500
const LINE_MAX_CHARS = 180
const MASKED_AT_ONCE = 8
const FOLDERS_SHOWN = 20
const SHOWN = { confirmed: 15, unconfirmed: 4, open: 4 } as const

const STANDING_TAG: Readonly<Record<keyof typeof SHOWN, string>> = {
  unconfirmed: 'not confirmed, does not hold yet',
  open: 'open question',
  confirmed: 'holds',
}
/** Whoever is in the chat: an internal decision never reaches a prompt others may see, not even by its count. */
const ANYBODY = { userId: null, leads: false } as const

/** What the project decided at a glance; the files under `/decisions/` say the rest. */
export async function buildDecisionLogBlock(projectId: string, organizationId: string): Promise<string | null> {
  if (!(await isOrgFeatureEnabled(FEATURE_FLAGS.decisionLog, organizationId))) return null
  const scope = { organizationId, projectId }
  const read = (standing: keyof typeof SHOWN) => sharedDecisions(organizationId, [projectId], { standing, limit: SHOWN[standing] })
  const [counts, folders, holding, waiting, open] = await Promise.all([
    countDecisions(scope, ANYBODY),
    listDecisionFolders(scope, ANYBODY),
    read('confirmed'),
    read('unconfirmed'),
    read('open'),
  ])
  if (counts.holds + counts.unconfirmed + counts.open + counts.replaced + counts.outdated === 0) return `${DECISION_LOG_HEADER}\n(nothing recorded yet)`
  const masked = async (text: string): Promise<string> => (await maskChatText(organizationId, text)).text
  const linesOf = (decisions: readonly SharedDecision[]) =>
    inPool<SharedDecision, DigestLineItem>(decisions, MASKED_AT_ONCE, async (decision) => {
      const content = await masked(decision.statement)
      return {
        tags: [
          `No. ${decision.number}`,
          STANDING_TAG[decision.standing as keyof typeof SHOWN],
          ...(decision.folder ? [await masked(`folder ${decision.folder}`)] : []),
          ...(decision.appliesTo ? [await masked(`only for ${decision.appliesTo}`)] : []),
          decision.day,
        ],
        content: content.length > LINE_MAX_CHARS ? `${content.slice(0, LINE_MAX_CHARS - 1)}…` : content,
      }
    })
  const folderLines = await inPool(folders.slice(0, FOLDERS_SHOWN), MASKED_AT_ONCE, async ({ name, ...held }) => ({
    tags: [`${held.holds} hold`, `${held.unconfirmed} not confirmed`, `${held.open} open`],
    content: await masked(name),
  }))
  return [
    DECISION_LOG_HEADER,
    `${counts.holds} hold, ${counts.unconfirmed} not confirmed, ${counts.open} open, ${counts.replaced + counts.outdated} replaced or outdated. The newest of each stand here; all of them are files under /decisions/. One only for a part goes before one for the whole project.`,
    formatBoundedDigest('Folders:', folderLines, FOLDERS_MAX_CHARS),
    formatBoundedDigest('What holds:', await linesOf(holding), HOLDING_MAX_CHARS),
    formatBoundedDigest('What does not hold yet:', await linesOf([...waiting, ...open]), WAITING_MAX_CHARS),
  ]
    .filter(Boolean)
    .join('\n')
}
