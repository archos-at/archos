/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import { PAGE_BLOCK_SYNTAX } from '@/lib/pages/block-syntax'
import type { ReadPage } from '@/lib/pages/page-wire'

vi.mock('../telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { describeOperation } from '../discovery'
import { fromOperationResult } from '../discovery-results'
import { validateOperationInput, type OperationInput } from '../dispatch'
import type { AgentPrincipal } from '../principal'
import { findOperation, type OperationName } from './index'

const ID = '6d0c1c7e-4a55-4f3e-9d3f-0a1b2c3d4e5f'
const principal = {
  actor: 'external_agent',
  credential: 'person',
  session: { userId: 'u', email: 'e@x.t', name: 'E', accessToken: '', organizationId: 'o', organizationMembershipId: 'om', role: 'admin', permissions: [], featureFlags: null },
  clientId: 'eval',
  scopes: [],
} as unknown as AgentPrincipal

const operation = (name: OperationName) => {
  const found = findOperation(name)
  if (!found) throw new Error(name)
  return found
}

const refusalOf = (body: Record<string, unknown>): string => {
  try {
    validateOperationInput(operation('wiki-edit'), { params: { id: ID }, body })
    return ''
  } catch (error) {
    return (error as Error).message
  }
}

const printed = (name: OperationName, status: number, body: unknown, input: OperationInput): string => {
  const [content] = fromOperationResult(operation(name), { status, ok: status < 400, body }, input, 'https://a.test').content
  return content?.type === 'text' ? content.text : ''
}

const ref = (id: string, title: string) => ({ id, title, href: `/app/office-shelf?doc=${id}`, icon: null })
const PAGE: ReadPage = {
  ...ref(ID, 'Dach'),
  filename: 'Dach.md',
  scope: 'office_shelf',
  projectId: null,
  folderId: null,
  markdown: '# Dach\n\n```ts\na\n```\n\n  Done: nothing\n',
  contentHash: 'abc',
  standing: 'typing',
  draftVersionId: null,
  agentEdit: null,
  held: [],
  mayEdit: true,
  editRefusal: null,
  editedAt: '2026-12-15T08:00:00.000Z',
  editedBy: 'Anna',
  parent: ref('p', 'Handbuch'),
  siblings: [],
  children: [ref('c', 'Kapitel')],
  links: [ref('t', 'Wand')],
  linksCut: false,
  linkedFrom: [ref('l', 'Schule')],
}

describe('how an agent learns to write a page', () => {
  it.each([
    ['document-upload', 'page'],
    ['document-version-change', 'edit-page'],
  ])('%s %s shows its whole input at once, with the blocks a page has said once', (name, variant) => {
    const shown = describeOperation({ principal } as Parameters<typeof describeOperation>[0], { name, variant }).structuredContent as { inputSchema: unknown; layered?: boolean }
    const schema = JSON.stringify(shown.inputSchema)
    expect(shown.layered).toBeUndefined()
    expect(schema.split(JSON.stringify(PAGE_BLOCK_SYNTAX).slice(1, -1))).toHaveLength(2)
  })

  it('reads where it uploads that a page of another tool moves over as a page, not as a file', () => {
    const described = describeOperation({ principal } as Parameters<typeof describeOperation>[0], { name: 'document-upload' })
    expect((described.structuredContent as { description: string }).description).toContain('a Notion page, notes and minutes are pages, not Word files')
  })

  it('is told what to send when a change is put another way', () => {
    expect(refusalOf({})).toContain('Send `edits`, `insert` or `wholeText`')
    expect(refusalOf({ append: 'x' })).toContain('has no field "append"; it takes id*, edits, insert, wholeText')
    expect(refusalOf({ insert: [{ markdown: 'x' }] })).toContain('exactly one of `position`, `before` or `after`')
    expect(refusalOf({ wholeText: 'x', insert: [{ markdown: 'x', position: 'end' }] })).toContain('goes without `edits` and `insert`')
    expect(refusalOf({ insert: [{ markdown: 'x', position: 'end' }] })).toBe('')
  })
})

describe('how an agent sees that a page of another tool fits', () => {
  it('is told what stayed behind, and how the pages under it follow', () => {
    const leftOut = [
      { kind: 'page', name: 'Aufgaben', source: 'https://app.example.com/p/2' },
      { kind: 'file', name: 'Plan', source: 'notion-file-block://c/d' },
    ]
    const text = printed('wiki-add', 201, { page: PAGE, leftOut }, { body: { title: 'Dach', scope: 'office_shelf' } })
    expect(text).toContain('page | Aufgaben | https://app.example.com/p/2')
    expect(text).toContain('file | Plan | notion-file-block://c/d')
    expect(text).toContain(`parentId: ${ID}`)
    expect(text).toContain('Tell the person which are still missing')
    expect(printed('wiki-edit', 200, { saved: { id: ID, standing: 'agent_edit', held: [], contentHash: 'h', draftVersionId: 'v' }, leftOut }, { params: { id: ID } })).toContain(`parentId: ${ID}`)
  })

  it('is told which looks a page here does not have, and to look up what had no name', () => {
    const leftOut = [
      { kind: 'style', name: 'red' },
      { kind: 'icon', name: 'pizza' },
      { kind: 'page', name: '', source: 'https://app.example.com/p/7' },
    ]
    const text = printed('wiki-add', 201, { page: PAGE, leftOut }, { body: { title: 'Dach', scope: 'office_shelf' } })
    expect(text).toMatch(/no colours and no underlining: name what is missing to the person/)
    expect(text).toContain('look its `source` up there and write the name in')
  })

  describe('once it wrote', () => {
    const afterEditing = (held: ReadPage['held']) =>
      printed('wiki-edit', 200, { saved: { id: ID, standing: 'agent_edit', held, contentHash: 'h', draftVersionId: 'v' } }, { params: { id: ID } })

    it('is told that its words are on the page, when search uses them, and that the person can undo them', () => {
      const text = afterEditing([])
      expect(text).toContain('on the page now. Search and answers use it after about two minutes')
      expect(text).toContain('The person can undo it on the page')
      expect(text).not.toContain('no call that takes this back')
    })

    it('is told that the office holds them back, not that search will use them', () => {
      const text = afterEditing([{ kind: 'iban' }])
      expect(text).toContain('upload screening holds it back')
      expect(text).not.toContain('two minutes')
    })

    it('is not told anywhere that they wait for somebody to keep them', () => {
      for (const name of ['wiki-read', 'wiki-add', 'wiki-edit'] as const) expect(operation(name).description).not.toMatch(/\bkeeps?\b/i)
    })
  })

  it('gets on one page what stayed behind of a long text, not the text again', () => {
    const markdown = `Ein Absatz des Protokolls.\n\n`.repeat(900)
    const leftOut = [{ kind: 'file', name: 'Plan', source: 'notion-file-block://c/d' }]
    const text = printed('wiki-add', 201, { page: { ...PAGE, markdown }, leftOut }, { body: { title: 'Dach', scope: 'office_shelf', markdown } })
    expect(text).toContain(`page.markdown: saved, ${markdown.length} characters`)
    expect(text).toContain('file | Plan | notion-file-block://c/d')
    expect(text).not.toContain('answerPage')
    expect(text).not.toContain('Ein Absatz des Protokolls.')
  })

  it('hears nothing of it when everything came along', () => {
    expect(printed('wiki-add', 201, { page: PAGE, leftOut: [] }, { body: { title: 'Dach', scope: 'office_shelf' } })).not.toContain('tell the person')
  })
})

describe('what an agent reads of a page', () => {
  it('is its exact text, where it is, what is around it and that it may be edited', () => {
    const text = printed('wiki-read', 200, { page: PAGE }, { params: { id: ID } })
    expect(text).toContain(`\`\`\`\`markdown\n${PAGE.markdown}\`\`\`\``)
    expect(text).toContain(PAGE.href)
    expect(text).toContain('It may be edited.')
    for (const line of ['parent | Handbuch | p', 'child | Kapitel | c', '"links to" | Wand | t', '"linked from" | Schule | l']) expect(text).toContain(line)
  })

  it('says whether the agent wrote it, which is never a source for a normative value', () => {
    const byAgent = { ...PAGE, agentEdit: { versionId: 'v2', beforeVersionId: 'v1' } }
    expect(printed('wiki-read', 200, { page: byAgent }, { params: { id: ID } })).toContain('written by the agent, no person has edited it since')
    expect(printed('wiki-read', 200, { page: PAGE }, { params: { id: ID } })).not.toContain('written by the agent')
  })

  it('lists the sources the page cites, with what still stands there and where each opens', () => {
    const nowhere = { documentId: null, fileName: null, collection: null, shelf: null, projectId: null, href: null, publicUrl: null, page: null, clause: null, quote: null }
    const sources = [
      { ...nowhere, key: 'a', title: 'Konzept', kind: 'project', documentId: ID, page: 3, quote: 'höchstens 40 m', standing: 'absent' },
      { ...nowhere, key: 'b', title: 'Baugesetz, § 88', kind: 'building_law', publicUrl: 'https://example.org/a', clause: '§ 88', standing: 'unquoted' },
    ]
    const text = printed('wiki-sources-get', 200, { contentHash: 'abc', sources }, { params: { id: ID } })
    expect(text).toContain('2 sources the page cites')
    for (const words of ['absent', 'höchstens 40 m', ID, 'https://example.org/a']) expect(text).toContain(words)
  })

  it('says why it cannot be edited, and that an empty page is empty', () => {
    const text = printed(
      'wiki-read',
      200,
      { page: { ...PAGE, markdown: '\n', mayEdit: false, editRefusal: { reason: 'in-review', message: 'This page is in review; withdraw the review before you change it' } } },
      { params: { id: ID } },
    )
    expect(text).toContain('It cannot be edited now: This page is in review; withdraw the review before you change it.')
    expect(text).toContain('The page is still empty.')
    expect(text).not.toContain('```')
  })
})

describe('what an agent hears after a change', () => {
  it('is the refusal word for word, with the field it is about', () => {
    const error = '`edits[0].oldText` is in the page 2 times, so nothing was changed. Take in more of the text around it.'
    const text = printed('wiki-edit', 422, { error, code: 'UNPROCESSABLE', details: { reason: 'found_more_than_once', field: 'edits[0].oldText', count: 2 } }, { params: { id: ID } })
    expect(text).toBe(`Not run: ${error}\nDetails: {"reason":"found_more_than_once","field":"edits[0].oldText","count":2}`)
  })

  it('names the new page and the call that takes it back', () => {
    const text = printed('wiki-add', 201, { page: PAGE }, { body: { title: 'Dach', scope: 'office_shelf' } })
    expect(text).toContain(`href: ${PAGE.href}`)
    expect(text).toContain(`Undo: delete-operation {"name":"document-update","input":{"act":"bin","id":"${ID}"}}`)
  })
})
