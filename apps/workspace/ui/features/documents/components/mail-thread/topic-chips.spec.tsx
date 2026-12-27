import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { render, screen } from '@/test-utils'
import type { ProjectTopicsView } from '@/lib/project-topics/project-topics-wire'
import { TopicChips, type TopicChipsClient } from './topic-chips'

const BOOK: ProjectTopicsView = {
  topics: [
    { id: 'traeger', name: 'Träger DG – Lastannahme', definition: 'Welche Last der Träger im DG trägt.', tags: ['A-201'] },
    { id: 'stellplaetze', name: 'Stellplätze Tiefgarage', definition: null, tags: [] },
  ],
  canEdit: true,
}

function client(): TopicChipsClient {
  return {
    list: vi.fn(async () => BOOK),
    create: vi.fn(async (_project: string, body: { name: string }) => ({ id: 'neu', name: body.name, definition: null, tags: [] })),
    link: vi.fn(async () => undefined),
    unlink: vi.fn(async () => undefined),
  }
}

beforeEach(() => vi.clearAllMocks())

describe('TopicChips', () => {
  it('links each topic to its page, and offers nothing to a reader of a thread without topics', () => {
    const { rerender } = render(
      <TopicChips projectId="p" topics={[BOOK.topics[0]!]} target={{ kind: 'thread', threadId: 't' }} canEdit={false} onChanged={vi.fn()} client={client()} />,
    )
    expect(screen.getByRole('link', { name: 'Träger DG – Lastannahme' })).toHaveAttribute('href', '/app/projects/p/topics/traeger')
    expect(screen.queryByTestId('topic-chips-add')).toBeNull()
    expect(screen.queryByTestId('topic-chip-remove')).toBeNull()
    rerender(<TopicChips projectId="p" topics={[]} target={{ kind: 'thread', threadId: 't' }} canEdit={false} onChanged={vi.fn()} client={client()} />)
    expect(screen.queryByTestId('topic-chips-thread')).toBeNull()
  })

  it('puts the thread under a topic the project has, with one click', async () => {
    const topics = client()
    const onChanged = vi.fn()
    render(<TopicChips projectId="p" topics={[]} target={{ kind: 'thread', threadId: 't' }} canEdit onChanged={onChanged} client={topics} />)

    await userEvent.click(screen.getByTestId('topic-chips-add'))
    await userEvent.click(await screen.findByRole('button', { name: /Stellplätze Tiefgarage/ }))

    expect(topics.link).toHaveBeenCalledWith('p', 'stellplaetze', { kind: 'thread', threadId: 't' })
    expect(onChanged).toHaveBeenCalled()
  })

  it('finds a topic by a tag, and names a new topic for a single mail', async () => {
    const topics = client()
    render(<TopicChips projectId="p" topics={[BOOK.topics[1]!]} target={{ kind: 'mail', entryId: 'e' }} canEdit onChanged={vi.fn()} client={topics} />)

    await userEvent.click(screen.getByTestId('topic-chips-add'))
    await screen.findByTestId('topic-chips-choices')
    await userEvent.type(screen.getByTestId('topic-chips-query'), 'a-201')
    expect(screen.getAllByTestId('topic-chips-pick').map((pick) => pick.textContent)).toEqual([expect.stringContaining('Träger DG')])

    await userEvent.clear(screen.getByTestId('topic-chips-query'))
    await userEvent.type(screen.getByTestId('topic-chips-query'), 'Brandschutz TG')
    await userEvent.click(screen.getByTestId('topic-chips-create'))

    expect(topics.create).toHaveBeenCalledWith('p', { name: 'Brandschutz TG' })
    expect(topics.link).toHaveBeenCalledWith('p', 'neu', { kind: 'mail', entryId: 'e' })
  })

  it('takes the mail from a topic', async () => {
    const topics = client()
    render(<TopicChips projectId="p" topics={[BOOK.topics[0]!]} target={{ kind: 'mail', entryId: 'e' }} canEdit onChanged={vi.fn()} client={topics} />)
    await userEvent.click(screen.getByTestId('topic-chip-remove'))
    expect(topics.unlink).toHaveBeenCalledWith('p', 'traeger', { kind: 'mail', entryId: 'e' })
  })
})
