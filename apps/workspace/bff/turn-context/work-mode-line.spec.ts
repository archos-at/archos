// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { renderWorkspaceBlock, type WorkspaceFacts } from './workspace-block'
import { workModeLine } from './work-mode-line'

const facts = (workMode: WorkspaceFacts['workMode']): WorkspaceFacts => ({
  organizationRole: 'member',
  projectRole: null,
  project: null,
  conversation: { id: 'c1', workspaceRead: 'all' },
  inboxWaiting: null,
  activeRuns: null,
  proposals: [],
  proposalsTruncated: false,
  openModels: [{ name: 'Haus', linked: true, selected: 0 }],
  cadStanding: { switchedOn: true, systems: ['windows'], computers: [] },
  workMode,
})

describe('what the agent knows of the work mode', () => {
  it('says which one is in force, and that the answer of the call decides what may be said', () => {
    expect(workModeLine({ mode: 'ask', allowed: true, backToAsking: false })).toContain("waits for the asker's yes")
    expect(workModeLine({ mode: 'report', allowed: true, backToAsking: false })).toContain('call nothing done before the answer does')
    expect(workModeLine({ mode: 'report', allowed: true, backToAsking: true })).toContain('waits for their yes again')
    expect(workModeLine({ mode: 'ask', allowed: false, backToAsking: false })).toContain('the office has everything asked')
  })

  it('promises that nothing happens by itself only where that is true', () => {
    const asked = renderWorkspaceBlock(facts({ mode: 'ask', allowed: true, backToAsking: false }))
    expect(asked).toContain('never changes a model by itself')
    const reported = renderWorkspaceBlock(facts({ mode: 'report', allowed: true, backToAsking: false }))
    expect(reported).not.toContain('never changes a model by itself')
    expect(reported).toContain('tried out completely')
    const backAgain = renderWorkspaceBlock(facts({ mode: 'report', allowed: true, backToAsking: true }))
    expect(backAgain).toContain('never changes a model by itself')
  })

  it('says nothing of a mode where nobody typed the turn', () => {
    expect(renderWorkspaceBlock(facts(null))).not.toContain('work mode:')
    expect(renderWorkspaceBlock(facts(null))).toContain('never changes a model by itself')
  })
})
