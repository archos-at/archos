import { describe, expect, test } from 'vitest'
import { sanitizeRetrievalLedger } from '@/lib/conversations/message-retrieval-ledger'
import { ledgerFan } from '../../lib/retrieval-rounds'

const ledger = sanitizeRetrievalLedger([
  {
    index: 0,
    key: 'status.action.workspaceCall',
    tools: ['workspace__call'],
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
