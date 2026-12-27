import 'server-only'
import { z } from 'zod'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getBackendUrl } from '@/lib/backend-proxy'
import { internalServiceHeaders } from '@/lib/internal-auth'
import type { Holding } from './alongside'
import { deskOf, everybodysDesk } from './desk'
import { listHolding } from './repository'
import type { DecisionSuggestion } from './wire'

const MOST_HELD = 64
const MOST_FOLDERS = 40
const EXAMPLES_PER_FOLDER = 3
const SENTENCE_LENGTH = 500
const EXAMPLE_LENGTH = 120
const TIMEOUT_MS = 6_000

const answerSchema = z.object({ folder: z.string().nullable(), conflicts: z.array(z.string()) })
const NOTHING: DecisionSuggestion = { folder: null, conflicts: [] }

const cut = (text: string, length: number): string => text.slice(0, length).toWellFormed()
const inItsPlace = ({ statement, appliesTo }: Holding): string => cut(appliesTo ? `${appliesTo}: ${statement}` : statement, SENTENCE_LENGTH)

function foldersOf(newestFirst: readonly Holding[]): { name: string; examples: string[] }[] {
  const examples = new Map<string, string[]>()
  for (const { folder, statement } of newestFirst) {
    if (folder === null) continue
    const known = examples.get(folder) ?? []
    if (known.length < EXAMPLES_PER_FOLDER) examples.set(folder, [...known, cut(statement, EXAMPLE_LENGTH)])
  }
  return [...examples].slice(0, MOST_FOLDERS).map(([name, some]) => ({ name, examples: some }))
}

/** What a model reads out of a sentence somebody is typing. It never sees an internal decision, and without an answer the window works as before. */
export async function suggestForDecision(session: AuthorizedSession, projectId: string, { statement }: { statement: string }): Promise<DecisionSuggestion> {
  const { scope, reader } = everybodysDesk(await deskOf(session, projectId, 'write'))
  const holding = (await listHolding(scope, reader)).toSorted((a, b) => b.number - a.number)
  if (holding.length === 0) return NOTHING
  const held = holding.slice(0, MOST_HELD).map((one) => ({ id: one.id, statement: inItsPlace(one) }))
  const backend = getBackendUrl()
  try {
    const response = await agentHostFetch(`${backend}/v1/decision-suggestion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...internalServiceHeaders(backend), 'x-organization-id': session.organizationId },
      body: JSON.stringify({ statement: cut(statement, SENTENCE_LENGTH), folders: foldersOf(holding), held }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const { folder, conflicts } = answerSchema.parse(await response.json())
    const known = new Set(held.map(({ id }) => id))
    return { folder: holding.some((one) => one.folder === folder) ? folder : null, conflicts: conflicts.filter((id) => known.has(id)) }
  } catch (error) {
    console.warn('[decisions] No suggestion for a decision being recorded:', error)
    return NOTHING
  }
}
