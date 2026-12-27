import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test-utils'
import { DocumentTopicsEditor } from './document-topics-editor'

describe('DocumentTopicsEditor', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue(Response.json({}))
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const saved = () => fetchMock.mock.calls.map(([url, init]) => [url, JSON.parse(String((init as RequestInit).body))])
  const topicInput = () => screen.getByRole('textbox', { name: 'Add topic' })

  it('adds a topic in the person’s own words and keeps the tags beside it', async () => {
    const onSaved = vi.fn()
    render(<DocumentTopicsEditor fileId="doc-1" tags={['Grundriss']} initialTopics={['Holzbau']} onSaved={onSaved} />)

    await userEvent.type(topicInput(), 'Dach  begrünung,{Enter}')

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('doc-1', ['Holzbau', 'Dach begrünung']))
    expect(saved()).toEqual([['/api/documents/doc-1/tags', { tags: ['Grundriss'], topics: ['Holzbau', 'Dach begrünung'] }]])
  })

  it('removes a topic', async () => {
    render(<DocumentTopicsEditor fileId="doc-1" tags={[]} initialTopics={['Holzbau', 'Lärm']} />)

    await userEvent.click(screen.getByRole('button', { name: 'Remove tag Holzbau' }))

    await waitFor(() => expect(saved()).toEqual([['/api/documents/doc-1/tags', { tags: [], topics: ['Lärm'] }]]))
  })

  it('drops what was typed on Escape', async () => {
    render(<DocumentTopicsEditor fileId="doc-1" tags={[]} initialTopics={[]} />)

    await userEvent.type(topicInput(), 'Holzbau{Escape}')

    expect(topicInput()).not.toHaveFocus()
    expect(topicInput()).toHaveValue('')
    expect(saved()).toEqual([])
  })

  it('leaves words that make no topic in the field', async () => {
    render(<DocumentTopicsEditor fileId="doc-1" tags={[]} initialTopics={[]} />)

    await userEvent.type(topicInput(), 'viel zu viele Worte dafür')
    await userEvent.tab()

    expect(topicInput()).toHaveValue('viel zu viele Worte dafür')
    expect(saved()).toEqual([])
  })
})
