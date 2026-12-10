import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DocumentView } from './document-view'
import { openDetails } from './document-view.fixtures'
import { PRODUCT_NAME } from '@/lib/brand'

describe('DocumentView — a report the agent wrote', () => {
  const generated = {
    id: 'doc-9',
    filename: 'Tiefenrecherche_Brandschutz.pdf',
    displayName: null,
    fileSize: 1048576,
    contentType: 'application/pdf',
    status: 'stored',
    folderId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    errorMessage: null,
    summary: null,
    pageCount: null,
    chunkCount: null,
    contentTypes: null,
    tags: null,
    topics: null,
    capture: null,
    authoredBy: 'agent' as const,
  }

  it('drops the read-by section, which would be a false claim', () => {
    render(<DocumentView placement="page" file={generated} projectId="proj-1" showMetadataPanel />)
    openDetails()

    expect(screen.queryByText(`Read by ${PRODUCT_NAME}`)).not.toBeInTheDocument()
    expect(screen.getByTestId('file-preview-facts')).toHaveTextContent('PDF')
  })

  it('offers asking the agent in the header and still says the report is not in the knowledge base', async () => {
    render(<DocumentView placement="page" file={generated} projectId="proj-1" />)

    const discuss = screen.getByRole('button', { name: `Ask ${PRODUCT_NAME}` })
    expect(discuss).toBeEnabled()
    expect(discuss).toHaveAttribute('title', `Created by ${PRODUCT_NAME} — not in the knowledge base`)
  })

  it('calls a published agent document what it is: in the knowledge base', () => {
    render(<DocumentView placement="page" file={{ ...generated, status: 'completed' }} projectId="proj-1" />)

    const discuss = screen.getByRole('button', { name: `Ask ${PRODUCT_NAME}` })
    expect(discuss).not.toHaveAttribute('title', `Created by ${PRODUCT_NAME} — not in the knowledge base`)
  })

  it('names the agent only for a document the agent wrote', () => {
    render(<DocumentView placement="page" file={{ ...generated, authoredBy: 'user', status: 'stored' }} projectId="proj-1" />)

    const discuss = screen.getByRole('button', { name: `Ask ${PRODUCT_NAME}` })
    expect(discuss).not.toHaveAttribute('title', `Created by ${PRODUCT_NAME} — not in the knowledge base`)
  })

  it('says nothing extra about a document that is simply still being read', () => {
    render(
      <DocumentView placement="page" file={{ ...generated, status: 'processing', authoredBy: 'user' }} projectId="proj-1" />
    )

    const discuss = screen.getByRole('button', { name: `Ask ${PRODUCT_NAME}` })
    expect(discuss).toBeEnabled()
    expect(discuss).not.toHaveAttribute('title')
  })
})
