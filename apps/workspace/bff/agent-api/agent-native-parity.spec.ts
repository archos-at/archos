import { describe, expect, it } from 'vitest'
import { TOOL_STEP_KINDS } from '@/shared/agent-tools.generated'
import { EXPOSURE } from './exposure.config'
import { pinnedToolName } from './exposure'

// Nothing for the agent alone (headless-first.md): every bound tool names its operation, or why no person needs it.
type Category = 'agent-mechanics' | 'external-service' | 'owed'

const AGENT_ONLY: Readonly<Record<string, { category: Category; reason: string }>> = {
  call: {
    category: 'agent-mechanics',
    reason: 'the door itself: workspace__call runs an operation a person reaches',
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
  view_guide: {
    category: 'agent-mechanics',
    reason: 'the agent reads how to draw a view; a person sees the view itself',
  },
  surface_documents: { category: 'agent-mechanics', reason: 'shows files as cards in the answer' },
  point: { category: 'agent-mechanics', reason: "points at a place on the person's open page" },
  highlight: {
    category: 'agent-mechanics',
    reason: "highlights a place on the person's open page",
  },
  room: { category: 'agent-mechanics', reason: 'reads who is on the review canvas with the agent' },
  marks: {
    category: 'agent-mechanics',
    reason: 'reads the marks of the open document; annotation-list is its operation',
  },
  read_passage: {
    category: 'agent-mechanics',
    reason: 'reads a cited passage; passage-read is its operation',
  },
  web_search_tool: {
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
    const agent = (exposure as { agent?: unknown }).agent
    if (agent === 'tool') tools.add(pinnedToolName(name))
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
      'pin its operation (agent: \'tool\'), bind it (agent: native:<tool>) or list it in AGENT_ONLY'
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
