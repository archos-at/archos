import { describe, expect, it } from 'vitest'
import { TOOL_STEP_KINDS } from '@/shared/agent-tools.generated'
import { EXPOSURE } from './exposure.config'
import { pinnedToolName } from './exposure'
import { routeNamesOfRow } from './catalog/merged-routes'

// Nothing for the agent alone (headless-first.md): every bound tool names its operation, or why no person needs it.
type Category = 'agent-mechanics' | 'external-service' | 'owed'

const AGENT_ONLY: Readonly<Record<string, { category: Category; reason: string }>> = {
  call_operation: {
    category: 'agent-mechanics',
    reason: 'the door itself: call_operation runs an operation a person reaches',
  },
  ls: { category: 'agent-mechanics', reason: "the agent's own working directory of drafts" },
  read_file: {
    category: 'agent-mechanics',
    reason: "the agent's working directory; passage-read is its operation",
  },
  write_file: {
    category: 'agent-mechanics',
    reason: "the agent's own working directory of drafts",
  },
  edit_file: { category: 'agent-mechanics', reason: "the agent's own working directory of drafts" },
  present_draft: { category: 'agent-mechanics', reason: 'shows a draft as a card in the answer' },
  show_view: { category: 'agent-mechanics', reason: 'shows an HTML view in the answer' },
  surface_documents: { category: 'agent-mechanics', reason: 'shows files as cards in the answer' },
  presence: {
    category: 'agent-mechanics',
    reason: "reads who is on the review canvas with the agent, and points or frames a place on the others' open page",
  },
  annotation_list: {
    category: 'agent-mechanics',
    reason: 'reads the marks of the open document; annotation-list is its operation',
  },
  read_passage: {
    category: 'agent-mechanics',
    reason: 'reads a cited passage; passage-read is its operation',
  },
  web_search: {
    category: 'external-service',
    reason: 'a proxied search; the person has a browser',
  },
  propose_file_change: {
    category: 'agent-mechanics',
    reason:
      'drafts a change card the agent may not make itself; proposal-create stores it on the door and the person ' +
      'applies it with proposal-apply, or moves, renames and files with the document and folder operations',
  },
}

const OWED_AT_MOST = 0

function nativeTools(): Set<string> {
  const tools = new Set<string>()
  for (const [name, exposure] of Object.entries(EXPOSURE)) {
    const agent = (exposure as { shortcut?: unknown }).shortcut
    if (agent === 'tool') for (const route of routeNamesOfRow(name)) tools.add(pinnedToolName(route))
    if (typeof agent === 'string' && agent.startsWith('native:')) {
      tools.add(agent.slice('native:'.length).replace(/^canvas__/, ''))
    }
  }
  return tools
}

describe('nothing for the agent alone', () => {
  it('every tool the agent binds is an operation a person reaches, or says why no person needs it', () => {
    const native = nativeTools()
    const unexplained = Object.keys(TOOL_STEP_KINDS).filter(
      (tool) => !native.has(tool) && !(tool in AGENT_ONLY)
    )
    expect(
      unexplained,
      'pin its operation (shortcut: \'tool\'), bind it (shortcut: native:<tool>) or list it in AGENT_ONLY'
    ).toEqual([])
  })

  it('a tool bound to an operation is not also excused', () => {
    const native = nativeTools()
    expect(
      Object.keys(AGENT_ONLY).filter((tool) => native.has(tool) && tool !== 'read_file')
    ).toEqual([])
  })

  it('what is owed to the person only shrinks', () => {
    const owed = Object.values(AGENT_ONLY).filter((entry) => entry.category === 'owed')
    expect(owed.length).toBeLessThanOrEqual(OWED_AT_MOST)
  })
})
