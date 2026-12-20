import { describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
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
