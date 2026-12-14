import { describe, expect, it } from 'vitest'
import { documentAskQuestion, documentQuestionHref } from './document-question'

describe('documentAskQuestion', () => {
  it('names the file so the agent can retrieve it', () => {
    expect(documentAskQuestion('Brandschutz.pdf')).toContain('Brandschutz.pdf')
    expect(documentAskQuestion('Brandschutz.pdf', 'keyPoints')).toContain('Brandschutz.pdf')
    expect(documentAskQuestion('Brandschutz.pdf', 'oib')).toContain('Brandschutz.pdf')
  })
})

describe('documentQuestionHref', () => {
  it('opens chat with the file as subject and no canned question', () => {
    expect(documentQuestionHref('proj-1', 'doc-9')).toBe(
      '/app/projects/proj-1/chat?new=1&doc=doc-9',
    )
  })

  it('carries the filename as retrieval identity, not as a canned question', () => {
    const href = new URL(documentQuestionHref('proj-1', 'doc-9', { filename: 'Brandschutz.pdf' }), 'https://grid.test')
    expect(href.searchParams.get('file')).toBe('Brandschutz.pdf')
    expect(href.searchParams.get('ask')).toBeNull()
  })
})
