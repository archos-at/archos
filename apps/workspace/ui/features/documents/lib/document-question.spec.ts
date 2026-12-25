// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { documentAskQuestion, documentQuestionArrival, documentQuestionHref, fileItemFromStatus } from './document-question'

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

describe('a question about a document outside a project', () => {
  const DOC = '5f5b7a5c-1f0e-4a9d-9c3a-2f2f9a1b7c11'

  it.each(['office_shelf', 'personal'] as const)('opens the personal chat, carrying the shelf of a file in %s', (shelf) => {
    const href = new URL(documentQuestionHref({ projectId: null, shelf }, DOC, { filename: 'Hausordnung.pdf' }), 'https://grid.test')
    expect(href.pathname).toBe('/app/personal/chat')
    expect(Object.fromEntries(href.searchParams)).toEqual({ new: '1', doc: DOC, file: 'Hausordnung.pdf', shelf })
  })

  it('arrives as the subject of the new chat, with the question asked', () => {
    const href = documentQuestionHref({ projectId: null, shelf: 'personal' }, DOC, { ask: 'Was steht drin?', filename: 'Notiz.pdf' })
    expect(documentQuestionArrival(new URL(href, 'https://grid.test').searchParams)).toEqual({
      ask: 'Was steht drin?',
      subject: { resourceType: 'document', resourceId: DOC, filename: 'Notiz.pdf', title: 'Notiz.pdf', shelf: 'personal' },
    })
  })

  it('arrives as a question alone where the link names no document', () => {
    expect(documentQuestionArrival(new URLSearchParams({ new: '1', ask: 'Gestalte unser Erscheinungsbild.' }))).toEqual({
      ask: 'Gestalte unser Erscheinungsbild.',
      subject: null,
    })
    expect(documentQuestionArrival(new URLSearchParams({ new: '1' }))).toBeNull()
  })

  it('takes no subject from a link without a shelf outside a project or with a malformed id', () => {
    expect(documentQuestionArrival(new URLSearchParams({ doc: DOC }))).toBeNull()
    expect(documentQuestionArrival(new URLSearchParams({ doc: DOC, shelf: 'project' }))).toBeNull()
    expect(documentQuestionArrival(new URLSearchParams({ doc: 'not-an-id', shelf: 'personal' }))).toBeNull()
  })
})

describe('fileItemFromStatus', () => {
  it('leaves open who wrote the document and where its page stands when the answer does not say', () => {
    const file = fileItemFromStatus({ id: 'doc-1', filename: 'Notiz.md', authoredBy: null })
    expect(file.authoredBy).toBeUndefined()
    expect(file.pageFacts).toBeUndefined()
    expect(fileItemFromStatus({ id: 'doc-1', filename: 'Notiz.md', authoredBy: 'agent' }).authoredBy).toBe('agent')
  })
})
