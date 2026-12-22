import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import type { DocumentVersionState } from '@/lib/documents/lifecycle-types'
import { DocumentLifecyclePosition } from './document-lifecycle-position'
import { PRODUCT_NAME } from '@/lib/brand'

function version(state: DocumentVersionState) {
  return { state }
}

describe('DocumentLifecyclePosition — the sentence', () => {
  it('points at the published version while a newer one waits for approval', () => {
    render(<DocumentLifecyclePosition version={version('in_review')} lifecycle="active" live />)

    const meaning = screen.getByTestId('document-lifecycle-meaning')
    expect(meaning).toHaveTextContent('Waiting for approval')
    expect(meaning).toHaveTextContent('answers from the published revision')
  })

  it('does not point at a published version when there is none', () => {
    render(<DocumentLifecyclePosition version={version('in_review')} lifecycle="active" />)

    const meaning = screen.getByTestId('document-lifecycle-meaning')
    expect(meaning).toHaveTextContent('Waiting for approval')
    expect(meaning).toHaveTextContent(`${PRODUCT_NAME} does not answer from it`)
    expect(meaning).not.toHaveTextContent('published revision')
  })
})
