import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { filesCopy } from '@/i18n/namespaces/files'
import { IngestFailureNotice } from './ingest-failure-notice'

const sentences = filesCopy.messages.en.ingestFailure

describe('IngestFailureNotice', () => {
  it.each([
    ['encrypted', sentences.encrypted],
    ['unsupported', sentences.unsupported],
    ['refused', sentences.refused],
    ['crashed', sentences.crashed],
    ['extraction_failed', sentences.extraction_failed],
  ])('says the sentence of the reason the reading failed with (%s)', (reason, sentence) => {
    render(<IngestFailureNotice errorMessage={reason} />)

    expect(screen.getByText(sentence)).toBeInTheDocument()
  })

  it('says the general sentence for a text that is no reason, and never the text itself', () => {
    render(<IngestFailureNotice errorMessage="pdf_pages_unreadable: 3 of 40 pages could not be read" />)

    expect(screen.getByText(sentences.unknown)).toBeInTheDocument()
    expect(screen.queryByText(/pdf_pages_unreadable/)).toBeNull()
  })
})
