/**
 * @vitest-environment node
 *
 * A skill reaches every client the same way, the product's own chat and an outside agent over
 * the MCP door, and an outside agent holds only the door's operations. A served skill
 * that tells it to call `look`, `execute`, `present_draft` or `conversation_draft_file`
 * sends it to a tool it does not have, so a skill names the operation (`document-look`,
 * `script-run`, `conversation-message-change` `act: draft-file`). A tool only the product's
 * own screen has (`CLIENT_SIDE`) is named in a paragraph that says "in <product>'s own chat"
 * and gives the way for every other client beside it.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PRODUCT_NAME } from '@/lib/brand'
import { TOOL_STEP_KINDS } from '@/shared/agent-tools.generated'

const url = process.env.TEST_DATABASE_URL

const CLIENT_SIDE: Readonly<Record<string, string>> = {
  ask_user: 'ask-person, or the question in the reply',
  call_operation: 'the call by the operation\'s name, `tools.<name>` in a script-run',
  execute: 'script-run',
  present_draft: 'the files a script-run returns',
  presence: 'the sheet the answer points at',
  show_in_viewer: 'the answer itself',
  show_view: 'the answer itself',
}

const OWN_CHAT = new RegExp(`${PRODUCT_NAME}['’]s own chat`)

const RETIRED_FOR_THE_DOOR = ['bim_model_query', 'annotation_create', 'conversation_draft_file', 'cross_project_search', 'cross_project_brief']

const TOOLS: ReadonlySet<string> = new Set([...Object.keys(TOOL_STEP_KINDS), ...Object.keys(CLIENT_SIDE), ...RETIRED_FOR_THE_DOOR])

const CALL_TOOL = /`(?:call_operation|(?:call|read|change|delete)-operation)`/g

export function callToolsNamed(text: string): string[] {
  return [...text.matchAll(CALL_TOOL)].map(([named]) => `${named}: ${PRODUCT_NAME}'s own chat and the door call operations with different tools, so name the operation`)
}

const TICKED = /`([a-z][a-z0-9]*(?:_[a-z0-9]+)*)`|\btools\.([a-z][a-z0-9]*(?:_[a-z0-9]+)*)\(/g

export function toolNamesNotServable(text: string): string[] {
  const problems: string[] = []
  for (const paragraph of text.split(/\n\s*\n/)) {
    for (const match of paragraph.matchAll(TICKED)) {
      const name = match[1] ?? match[2]
      if (!name || !TOOLS.has(name)) continue
      const before = paragraph.slice(0, match.index)
      const after = paragraph.slice((match.index ?? 0) + match[0].length)
      if (/\bskill\s*$/.test(before) || /^\s+skill\b/.test(after)) continue
      const door = CLIENT_SIDE[name]
      if (door === undefined) problems.push(`\`${name}\` is a tool of ${PRODUCT_NAME}'s own chat, not an operation of the door: name its operation`)
      else if (!OWN_CHAT.test(paragraph)) problems.push(`\`${name}\` is only in ${PRODUCT_NAME}'s own chat: say so there, and give ${door} for every other client`)
    }
  }
  return problems
}

const NESTED_INPUT = /\bparams(?:\.\w+|: ?\{|,)|`(?:query|body)\.\w+|\b(?:query|body): ?\{/g

export function nestedInputsShown(text: string): string[] {
  return [...text.matchAll(NESTED_INPUT)].map(([shown]) => `${shown}: show the field at the top of \`input\`, as describe-operation does`)
}

const RETIRED_MEASURES = /(?<=[`"])(clearWidth|clearOpeningWidth)\b/g

export function retiredMeasuresNamed(text: string): string[] {
  return [...text.matchAll(RETIRED_MEASURES)].map(([name]) => `\`${name}\` is no measure: a door has openingWidth and passageWidth`)
}

const ROUND_BUDGET = /\bround budget\b|\bbudget is rounds\b|(?<!\bno (?:fixed )?)\bnumber of rounds\b|\bcosts? (?:a|one) round\b|\bcosts one, however many calls\b/gi

export function roundBudgetsClaimed(text: string): string[] {
  return [...text.matchAll(ROUND_BUDGET)].map(([claim]) => `${claim}: a turn is bounded by tool calls and input tokens, not by rounds, and each round says what is left`)
}

const RUN_FOLDER = /\/workspace\/([\w-]+)\//g
const FOLDERS_IN_A_RUN: ReadonlySet<string> = new Set(['design', 'in', 'skills'])

export function foldersNoRunHolds(text: string): string[] {
  return [...text.matchAll(RUN_FOLDER)]
    .filter(([, folder]) => !FOLDERS_IN_A_RUN.has(folder ?? ''))
    .map(([named]) => `${named}: a run holds no such folder and writing into it fails, so name a file directly under /workspace/`)
}

const OWN = `${PRODUCT_NAME}'s own chat`

describe('the tool names a skill may use', () => {
  it('lets a door operation stand and a client-side tool stand in a paragraph that says where it lives', () => {
    expect(toolNamesNotServable('Use `script-run`, then `document-look` on page 1.')).toEqual([])
    expect(toolNamesNotServable(`In ${OWN}, \`present_draft\` shows it; through the door the run returns the file.`)).toEqual([])
    expect(toolNamesNotServable('Read the `execute` skill first, and the skill `look`.')).toEqual([])
  })

  it('fails a tool that only the product’s agent holds', () => {
    expect(toolNamesNotServable('Open it with `conversation_draft_file`.')).toHaveLength(1)
    expect(toolNamesNotServable('Call `bim_model_query`, then `await tools.annotation_create({})`.')).toHaveLength(2)
  })

  it('fails a client-side tool named without saying it is the product’s own', () => {
    expect(toolNamesNotServable('Show it with `present_draft`.')).toHaveLength(1)
    expect(toolNamesNotServable(`\`presence\` marks it.\n\nIn ${OWN}, \`presence\` marks it.`)).toHaveLength(1)
  })
})

describe('the call tool a skill may not name', () => {
  it('fails the door’s three tools and the chat’s one, and lets an operation stand', () => {
    expect(callToolsNamed('through `call-operation`, `call_operation` or `delete-operation`')).toHaveLength(3)
    expect(callToolsNamed('run `document-review-submit`, then `search-operations`')).toEqual([])
  })
})

describe('the input a skill may show', () => {
  it('lets a flat call stand and fails a call in its three parts', () => {
    expect(nestedInputsShown('`bim-model-query` `{ modelId: <m>, op: "types" }`')).toEqual([])
    expect(nestedInputsShown('`{ params: { id: <doc> }, body: { older: <B> } }`')).toHaveLength(2)
    expect(nestedInputsShown('inputs are `{ params, query, body }`; takes `params.modelId`, `body.op`')).toHaveLength(3)
  })
})

describe('the budget a skill may claim', () => {
  it('fails a budget of rounds and lets asking in one round stand', () => {
    expect(roundBudgetsClaimed('## The budget is rounds\n\nAfter a fixed number of rounds it stops. Fetching it costs a round.')).toHaveLength(3)
    expect(roundBudgetsClaimed('A round is everything sent at once and costs one, however many calls it holds.')).toHaveLength(1)
    expect(roundBudgetsClaimed('There is no fixed number of rounds.')).toEqual([])
    expect(roundBudgetsClaimed('Look at the plan in the same round as the measurement, and round only at the end.')).toEqual([])
  })
})

describe('the folder a skill may send a file to', () => {
  it('lets the folders of a run and a file beside them stand, and fails any other', () => {
    expect(foldersNoRunHolds('Read `/workspace/in/a.dxf`, `/workspace/design/README.md` and `/workspace/skills/docx/x.js`, write `/workspace/<name>.dxf`.')).toEqual([])
    expect(foldersNoRunHolds('Write it to `/workspace/out/` under a new name.')).toHaveLength(1)
  })
})

describe.skipIf(!url)('the platform skills as the door serves them, against live Postgres', () => {
  beforeAll(() => {
    vi.stubEnv('APP_DATABASE_URL', url)
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  it('name no tool the door does not serve, no retired measure, no budget of rounds and no folder a run lacks, and show every input flat', async () => {
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const { getDb, closeDb } = await import('@/lib/db')
    const { platformSkillFiles, platformSkills } = await import('@/lib/db/schema/platform-skills')
    const { and, eq } = await import('drizzle-orm')
    try {
      const rows = await withPlatformAccess('served-tool-names integration spec', () =>
        getDb()
          .select({ skill: platformSkills.name, path: platformSkillFiles.path, content: platformSkillFiles.content })
          .from(platformSkillFiles)
          .innerJoin(platformSkills, eq(platformSkills.id, platformSkillFiles.skillId))
          .where(and(eq(platformSkillFiles.isText, true), eq(platformSkills.published, true))),
      )
      expect(rows.length).toBeGreaterThan(0)
      const said = (row: (typeof rows)[number], problemsOf: (text: string) => string[]) =>
        problemsOf(Buffer.from(row.content).toString('utf8')).map((problem) => `${row.skill}/${row.path}: ${problem}`)
      const found = rows.flatMap((row) => [...said(row, toolNamesNotServable), ...said(row, callToolsNamed), ...said(row, retiredMeasuresNamed), ...said(row, roundBudgetsClaimed), ...(row.path.endsWith('.md') ? [...said(row, nestedInputsShown), ...said(row, foldersNoRunHolds)] : [])])
      expect(found).toEqual([])
    } finally {
      await closeDb()
    }
  })
})
