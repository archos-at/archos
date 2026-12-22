import { describe, expect, it } from 'vitest'
import { AGENT_OPERATIONS } from '@/lib/agent-api/catalog'
import { annotationsOf } from '@/lib/agent-api/operation'
import { agentWritesOf, isRouteOfferedTo } from '@/lib/agent-api/exposure'
import { PROPOSAL_DECISION_OPERATIONS } from '@/lib/proposals/operation-applier'
import { ALWAYS_ASKS } from './verdicts'

const asked = AGENT_OPERATIONS.filter(
  (op) => !annotationsOf(op).readOnlyHint && !op.sensitivity && isRouteOfferedTo('turn', op.name) && agentWritesOf(op.name) !== 'direct'
)
const judged = Object.values(ALWAYS_ASKS).flat()

describe('which operations may ever run without asking', () => {
  it('is decided for every operation that asks today, once', () => {
    const open = asked.filter(({ name, standsAlone }) => !standsAlone && !judged.includes(name)).map(({ name }) => name)
    expect(open, 'give it a verdict in ALWAYS_ASKS, or facts in `standsAlone`').toEqual([])
    expect(judged.filter((name, index) => judged.indexOf(name) !== index)).toEqual([])
  })

  it('never carries both a verdict and facts, and no verdict for an operation that is gone', () => {
    const names = new Set(asked.map(({ name }) => name))
    expect(judged.filter((name) => !names.has(name))).toEqual([])
    expect(asked.filter(({ name, standsAlone }) => standsAlone && judged.includes(name)).map(({ name }) => name)).toEqual([])
  })

  it('is this short list, and nothing that deletes, sends, shares or decides a proposal', () => {
    const withFacts = AGENT_OPERATIONS.filter(({ standsAlone }) => standsAlone)
    expect(withFacts.map(({ name }) => name).sort()).toEqual([
      'cad-change-apply',
      'document-move',
      'document-rename',
      'personal-shelf-folder-create',
      'project-folder-create',
      'saved-search-create',
      'task-create',
      'work-mode-set',
    ])
    for (const op of withFacts) {
      expect(op.sensitivity, op.name).toBeUndefined()
      expect(op.method, op.name).not.toBe('DELETE')
      expect(PROPOSAL_DECISION_OPERATIONS.has(op.name), op.name).toBe(false)
    }
  })
})
