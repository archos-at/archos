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
  baseMarkdown: null,
  held: [],
  mayEdit: true,
  editRefusal: null,
  editedAt: '2026-12-15T08:00:00.000Z',
  editedBy: 'Anna',
  parent: ref('p', 'Handbuch'),
  siblings: [],
  children: [ref('c', 'Kapitel')],
  links: [ref('t', 'Wand')],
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

  it('is told what to send when a change is put another way', () => {
    expect(refusalOf({})).toContain('Send `edits`, `insert` or `wholeText`')
    expect(refusalOf({ append: 'x' })).toContain('has no field "append"; it takes id*, edits, insert, wholeText')
    expect(refusalOf({ insert: [{ markdown: 'x' }] })).toContain('exactly one of `position`, `before` or `after`')
    expect(refusalOf({ wholeText: 'x', insert: [{ markdown: 'x', position: 'end' }] })).toContain('goes without `edits` and `insert`')
    expect(refusalOf({ insert: [{ markdown: 'x', position: 'end' }] })).toBe('')
  })
})

describe('how an agent sees that a page of another tool fits', () => {
  it.each(['wiki-add', 'wiki-edit'] as const)('%s says by its name which Markdown it takes', (name) => {
    expect(operation(name).description).toContain('Notion-flavored Markdown')
  })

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

  it('is told that a person keeps what it wrote, not that nothing takes it back', () => {
    const text = printed('wiki-edit', 200, { saved: { id: ID, standing: 'agent_edit', held: [], contentHash: 'h', draftVersionId: 'v' } }, { params: { id: ID } })
    expect(text).toContain('once a person presses Keep there')
    expect(text).toContain('To undo it, use Undo on the page')
    expect(text).not.toContain('no call that takes this back')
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
    expect(text).toContain(`Undo: call-operation {"name":"document-update","input":{"act":"bin","id":"${ID}"}}`)
  })
})
