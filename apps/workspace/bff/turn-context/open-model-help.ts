import 'server-only'
import { cadMergedOperations, cadOperations } from '@/lib/agent-api/catalog/cad'
import { flatInputSchemaOf, flatVariantSchemaOf } from '@/lib/agent-api/discovery-input-schema'
import { resolveSkillSnapshot } from '@/lib/skills/service'

export const OPEN_MODEL_SKILL = 'open-model'

const [reading] = cadOperations
const [changing] = cadMergedOperations
const { preview, show } = changing.variants

const ALREADY_HERE = 'The model open in the person’s CAD program. Already looked up for you, whole, so call them as they stand. ' +
  'Showing or changing what elements have in common is one call: no script, no skill and no reading before it.'

/** The page and the inputs nearly every wish needs, so that neither costs the turn a round. */
export const openModelText = (page: string): string => [
  ALREADY_HERE,
  `cad-change, act preview. ${preview.description} Input: ${JSON.stringify(flatVariantSchemaOf(changing, 'preview'))}`,
  `cad-change, act show. ${show.description} Input: ${JSON.stringify(flatVariantSchemaOf(changing, 'show'))}`,
  `cad-read. ${reading.description} Input: ${JSON.stringify(flatInputSchemaOf(reading))}`,
  `/skills/${OPEN_MODEL_SKILL}/SKILL.md, already read for you:\n${page.trim()}`,
].join('\n')

export async function openModelHelp(organizationId: string): Promise<string> {
  return openModelText((await resolveSkillSnapshot(OPEN_MODEL_SKILL, organizationId)).body)
}
