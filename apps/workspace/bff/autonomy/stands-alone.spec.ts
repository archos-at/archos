import { describe, expect, it } from 'vitest'
import { AGENT_OPERATIONS } from '@/lib/agent-api/catalog'
import { PROPOSAL_DECISION_OPERATIONS } from '@/lib/proposals/operation-applier'

describe('which operations may ever run without asking', () => {
  it('is this short list, and nothing that deletes, controls or decides a proposal: every other one asks', () => {
    const alone = AGENT_OPERATIONS.filter(({ standsAlone }) => standsAlone)
    expect(alone.map(({ name }) => name).sort()).toEqual([
      'cad-change-apply',
      'document-move',
      'document-rename',
      'personal-shelf-folder-create',
      'project-folder-create',
      'saved-search-create',
      'task-create',
    ])
    for (const { name, method, sensitivity } of alone) {
      expect([method === 'DELETE', sensitivity, PROPOSAL_DECISION_OPERATIONS.has(name)], name).toEqual([false, undefined, false])
    }
  })
})
