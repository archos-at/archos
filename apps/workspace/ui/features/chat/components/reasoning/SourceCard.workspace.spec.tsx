import { describe, expect, test } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
import { chatCopy } from '@/i18n/namespaces/chat'
import { sanitizeRetrievalLedger } from '@/lib/conversations/message-retrieval-ledger'
import { ledgerFan } from '../../lib/retrieval-rounds'
import { BareSourceCard } from './SourceCard'

const copy = chatCopy.messages.en.thinking

const ledger = sanitizeRetrievalLedger([
  {
    index: 0,
    key: 'status.action.workspaceCall',
    tools: ['call_operation'],
    docs: [
      { name: 'project-member-list', shelf: 'workspace', repeat: false },
      { name: 'Baubeschreibung.docx', repeat: false },
    ],
    new_docs: ['project-member-list', 'Baubeschreibung.docx'],
    hits: 2,
    documents: 2,
  },
])!

describe('a workspace read in the ledger', () => {
  test('is a workspace slot, and a file beside it is not', () => {
    const [read, file] = ledgerFan(ledger[0]!, [])
    expect(read).toMatchObject({ name: 'project-member-list', workspace: true })
    expect(file?.workspace).toBeUndefined()
  })
})

const DRIVE = '3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f'
const NOTION = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'

describe('an answer of a connector', () => {
  test('two services stay two readings, one service asked twice is one', () => {
    const read = (connector_id: string, title: string) => ({ name: 'connector-call', shelf: 'workspace', connector_id, title })
    const [entry] = sanitizeRetrievalLedger([
      { index: 0, key: 'k', docs: [read(DRIVE, 'Google Drive'), read(NOTION, 'Notion'), read(DRIVE, 'Google Drive')] },
    ])!
    const fan = ledgerFan(entry!, [])
    expect(fan.map(({ connectorId, title, loci }) => [connectorId, title, loci?.length])).toEqual([
      [DRIVE, 'Google Drive', 2],
      [NOTION, 'Notion', 1],
    ])
    expect(new Set(fan.map(({ key }) => key)).size).toBe(2)
  })

  test('shows the service’s own icon and names it', () => {
    const { container } = render(<BareSourceCard name="connector-call" title="Google Drive" connectorId={DRIVE} workspace />)
    expect(screen.getByText('Used Google Drive')).toBeInTheDocument()
    const picture = container.querySelector('[data-slot="connector-icon"] img')!
    expect(picture).toHaveAttribute('src', `/api/connectors/${DRIVE}/icon`)
    fireEvent.error(picture)
    expect(container.querySelector('[data-slot="connector-icon"]')).toHaveTextContent(/^G$/)
  })

  test('lists the tools it used there', () => {
    const [entry] = sanitizeRetrievalLedger([
      {
        index: 0,
        key: 'k',
        docs: ['Search Notion', 'Create Notion pages'].map((detail) => ({ name: 'connector-call', shelf: 'workspace', connector_id: NOTION, title: 'Notion', detail, repeat: false })),
      },
    ])!
    const [notion] = ledgerFan(entry!, [])
    render(<BareSourceCard name="connector-call" title={notion!.title} connectorId={notion!.connectorId} loci={notion!.loci} workspace />)
    expect(screen.getByText('Search Notion, Create Notion pages')).toBeInTheDocument()
  })

  test('without a service it reads as the plain operation', () => {
    const { container } = render(<BareSourceCard name="connector-call" workspace />)
    expect(screen.getByText(copy.work.operation.connectorCall.done)).toBeInTheDocument()
    expect(container.querySelector('[data-slot="connector-icon"]')).toBeNull()
    expect(container.querySelector('.lucide-plug')).not.toBeNull()
  })
})

describe('the card of a workspace read', () => {
  test('an operation the chat has words for says what it did, never its name', () => {
    render(<BareSourceCard name="annotation-list" workspace />)
    expect(screen.getByText(copy.work.operation.annotationsRead.done)).toBeInTheDocument()
    expect(screen.queryByText('annotation-list')).not.toBeInTheDocument()
  })

  test('a stored read keeps the title it carries beside what it did', () => {
    render(<BareSourceCard name="project-member-list" title="List a project’s members" workspace />)
    expect(screen.getByText(copy.work.operation.membersRead.done)).toBeInTheDocument()
    expect(screen.getByText('List a project’s members')).toBeInTheDocument()
    expect(screen.queryByText('project-member-list')).not.toBeInTheDocument()
  })

  test('a route the chat has no words for reads as a workspace read, never its name', () => {
    render(<BareSourceCard name="no-such-route" workspace />)
    expect(screen.getByText(copy.node.workspaceRead)).toBeInTheDocument()
    expect(screen.queryByText('no-such-route')).not.toBeInTheDocument()
  })
})
