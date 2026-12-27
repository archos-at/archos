// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
/**
 * @vitest-environment node
 */
import { describe, test, expect } from 'vitest'
import { fixtureSteps, storedStep } from '@/test-utils/wire-v2-steps'
import { chatCopy } from '@/i18n/namespaces/chat'
import { getByPath } from '@/i18n/translate'
import { TOOL_STEP_KINDS } from '@/shared/agent-tools.generated'
import { deriveExecutedSteps, stepNameLabel } from './executed-steps'

const t = (key: string) => (key === 'thinking.stepName.skill' ? 'Skill: {name}' : key)

let n = 0
const tool = (name: string, status: 'running' | 'ok' | 'error' = 'ok') =>
  storedStep({ id: `tool:${(n += 1)}`, kind: 'tool', tool: name, status })

const skill = (fields: Record<string, unknown>) =>
  storedStep({ id: `skill:${String(fields.skill ?? 'x')}`, kind: 'skill', ...fields })

describe('every declared step kind has words in every locale', () => {
  test.each(['de', 'en'] as const)('%s names every step kind a tool declares', (locale) => {
    const chat = chatCopy.messages[locale]
    const missing = Object.entries(TOOL_STEP_KINDS).filter(
      ([, kind]) => typeof getByPath(chat, `thinking.stepName.${kind}`) !== 'string'
    )
    expect(missing.map(([tool]) => tool)).toEqual([])
  })
})

describe('a stored turn keeps its labels after a tool is renamed', () => {
  const RECORDED_BEFORE_THE_RENAME = [
    'web_search_tool',
    'call',
    'marks',
    'room',
    'memory_note_create',
    'task_delegate',
    'create_task',
    'remember',
    'project_lookup',
    'file_draft',
    'ifc_query',
    'knowledge_search',
    'law_lookup',
    'look',
    'ifc_measure',
    'dxf_measure',
    'drawing_measure',
    'bim_model_query',
    'annotation_create',
    'conversation_draft_file',
    'cross_project_search',
    'cross_project_brief',
  ]

  test.each(RECORDED_BEFORE_THE_RENAME)('%s still has a step name', (name) => {
    expect(stepNameLabel(name, t)).toMatch(/^thinking\.stepName\./)
  })

  test('the pointer reads as presence in the document, as it did before it was renamed', () => {
    for (const name of ['presence', 'room', 'point', 'highlight']) {
      expect(stepNameLabel(name, t)).toBe('thinking.stepName.presence')
    }
    expect(stepNameLabel('annotation_list', t)).toBe('thinking.stepName.annotations')
  })

  test('a stored pinned write reads as what it wrote, not as the workspace', () => {
    expect(stepNameLabel('annotation_update', t)).toBe('thinking.stepName.annotations')
    expect(stepNameLabel('personal_memory_create', t)).toBe('thinking.stepName.note')
    expect(stepNameLabel('cross_project_projects', t)).toBe('thinking.stepName.otherProjects')
  })
})

describe('deriveExecutedSteps', () => {
  test('a recorded turn: the tool and the activated skill, and no status line', () => {
    expect(
      deriveExecutedSteps(fixtureSteps('turn-answered.jsonl'), t).map((chip) => chip.label)
    ).toEqual(['thinking.stepName.corpus', 'Skill: Brandschutznachweis'])
  })

  test('tools of one kind share one chip, in run order', () => {
    const chips = deriveExecutedSteps(
      [
        tool('ris_search_tool'),
        tool('knowledge_search'),
        tool('ris_fetch_tool'),
        tool('write_file'),
      ],
      t
    )
    expect(chips.map((chip) => chip.label)).toEqual([
      'thinking.stepName.ris',
      'thinking.stepName.corpus',
      'thinking.stepName.draft',
    ])
  })

  test('a file tool on the office documents is a read or a listing, on the drafts it is drafting (ADR-0133)', () => {
    const fileStep = (name: string, mount?: string) =>
      storedStep({ id: `tool:${(n += 1)}`, kind: 'tool', tool: name, status: 'ok', ...(mount ? { mount } : {}) })
    const chips = deriveExecutedSteps(
      [
        fileStep('read_file', 'project'),
        fileStep('grep', 'estate'),
        fileStep('read_file', 'drafts'),
        fileStep('ls'),
      ],
      t
    )
    expect(chips.map((chip) => chip.label)).toEqual([
      'thinking.stepName.reading',
      'thinking.stepName.documents',
      'thinking.stepName.draft',
    ])
  })

  test('a read of a set-aside result, the history or a skill shows no chip', () => {
    const fileStep = (name: string, mount: string) =>
      storedStep({ id: `tool:${(n += 1)}`, kind: 'tool', tool: name, status: 'ok', mount })
    const chips = deriveExecutedSteps(
      [
        fileStep('read_file', 'results'),
        fileStep('grep', 'history'),
        fileStep('read_file', 'skills'),
        tool('deep_research'),
      ],
      t
    )
    expect(chips.map((chip) => chip.label)).toEqual(['thinking.stepName.deepResearch'])
  })

  test('the newest step under a chip decides whether it is running', () => {
    expect(deriveExecutedSteps([tool('ris_search_tool', 'running')], t)[0].running).toBe(true)
    expect(
      deriveExecutedSteps([tool('ris_search_tool', 'running'), tool('ris_fetch_tool')], t)[0]
        .running
    ).toBe(false)
    expect(
      deriveExecutedSteps([tool('ris_search_tool'), tool('ris_fetch_tool', 'running')], t)[0]
        .running
    ).toBe(true)
  })

  test('two named skills are two chips; loaded after activated stays one', () => {
    const chips = deriveExecutedSteps(
      [
        skill({ phase: 'activated', skill: 'a', title: 'A' }),
        skill({ phase: 'loaded', skill: 'a', title: 'A' }),
        storedStep({ id: 'skill:b', kind: 'skill', phase: 'activated', skill: 'b', title: 'B' }),
      ],
      t
    )
    expect(chips.map((chip) => chip.label)).toEqual(['Skill: A', 'Skill: B'])
  })
})
