import { describe, expect, it } from 'vitest'
import { proposalAskOf, sameChangeKey, type NamedTarget, type ProposedCall } from './proposal-ask'

const PROJECT = '35dd799b-0337-4e8d-a959-7b7ef1222435'
const FOLDER = 'aead187e-88d8-44d3-ae44-e5ecdf16794e'
const PLAN = 'afc1c35e-a862-4294-a5d7-f02b7e253ee0'

const project: NamedTarget = { type: 'project', id: PROJECT, name: 'Wettbewerb Nord' }
const folder: NamedTarget = { type: 'folder', id: FOLDER, name: '99 Archiv' }
const plan: NamedTarget = { type: 'document', id: PLAN, name: 'Lageplan.pdf' }

const call = (operation: string, input: Record<string, unknown>, summary = 'Do something (id: 1)'): ProposedCall =>
  ({ kind: 'operation', projectId: PROJECT, payload: { operation, input, summary } }) as unknown as ProposedCall
const move = (...documents: string[]): ProposedCall =>
  ({
    kind: 'file_operation',
    projectId: PROJECT,
    payload: { operation: 'move', operations: documents.map((document) => ({ document, document_id: PLAN, source: 'project', target_folder: '04 Pläne' })) },
  }) as unknown as ProposedCall

describe('what a proposal asks', () => {
  it('names the files and where they go, and counts the ones it leaves out', () => {
    expect(proposalAskOf(move('A.pdf', 'B.pdf', 'C.pdf', 'D.pdf'), [])).toMatchObject({ names: ['A.pdf', 'B.pdf'], more: 2, to: '04 Pläne' })
  })

  it('tells the folder things are put into from the things', () => {
    const asked = proposalAskOf(call('document-move-run-start', { body: { folderId: FOLDER, items: [{ kind: 'document', id: PLAN }] } }), [folder, plan])
    expect(asked).toMatchObject({ names: ['Lageplan.pdf'], to: '99 Archiv' })
  })

  it('says a new thing by its own name, not by what it is made from', () => {
    expect(proposalAskOf(call('design-system-create', { body: { name: 'Büro 2027', sourceDocumentId: PLAN } }), [plan])).toMatchObject({ names: ['Büro 2027'], to: null })
  })

  it('says who a call is for', () => {
    expect(proposalAskOf(call('document-assign', { body: { userId: 'u1' } }), [plan, { type: 'member', id: 'u1', name: 'Eva Sattler' }])).toMatchObject({
      names: ['Lageplan.pdf'],
      to: 'Eva Sattler',
    })
  })

  it('names the project only where the project is what changes', () => {
    expect(proposalAskOf(call('project-delete', { params: { id: PROJECT } }), [project]).names).toEqual(['Wettbewerb Nord'])
    expect(proposalAskOf(call('project-memory-delete', { params: { id: PROJECT, itemId: PLAN } }), [project]).names).toEqual([])
  })

  it('says a call that only switches something by its new state', () => {
    expect(proposalAskOf(call('project-status-set', { params: { id: PROJECT }, body: { status: 'closed' } }), [project]).turn).toBe('closed')
    expect(proposalAskOf(call('task-update', { body: { name: 'Weekly report', enabled: false } }), []).turn).toBe('off')
    expect(proposalAskOf(call('task-update', { body: { enabled: false, prompt: 'Write less' } }), []).turn).toBeNull()
  })

  it('shows no id and no markup, and says a service once', () => {
    const asked = proposalAskOf(call('connector-call', { body: { arguments: { pageId: PLAN, content: '## Protokoll\nmit **Statik**' } } }, 'Notion: Notion create pages'), [])
    expect(asked).toMatchObject({ service: 'Notion', names: ['create pages'], words: 'Protokoll mit Statik' })
  })

  it('says what a tool does where its name does, and to whom', () => {
    const asked = proposalAskOf(call('connector-call', { body: { tool: 'slack_send_message', arguments: { channel: '#umbau', text: 'Begehung verschoben' } } }, 'Slack: Send message'), [])
    expect(asked).toMatchObject({ service: 'Slack', act: { verb: 'send', thing: 'message' }, names: [], to: '#umbau', words: 'Begehung verschoben' })
  })

  it('names the decision itself, not where it was said', () => {
    const asked = proposalAskOf(call('project-decision-record', { body: { statement: 'Fenster in Lärche', source: { label: 'Telefonat' } } }), [])
    expect(asked).toMatchObject({ names: [], words: 'Fenster in Lärche' })
  })
})

describe('the same change', () => {
  it('is the same in whatever order its fields were stored', () => {
    expect(sameChangeKey(call('folder-create', { body: { name: 'A', parentId: FOLDER } }))).toBe(sameChangeKey(call('folder-create', { body: { parentId: FOLDER, name: 'A' } })))
  })

  it('is another one in another project or with another file', () => {
    expect(sameChangeKey(move('A.pdf'))).not.toBe(sameChangeKey(move('B.pdf')))
    expect(sameChangeKey(move('A.pdf'))).not.toBe(sameChangeKey({ ...move('A.pdf'), projectId: null }))
  })
})
