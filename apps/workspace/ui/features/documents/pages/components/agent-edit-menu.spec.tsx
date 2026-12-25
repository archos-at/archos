import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import { Toaster } from '@/components/ui/sonner'
import { I18nProvider } from '@/i18n'
import { PRODUCT_NAME } from '@/lib/brand'
import type { PageView } from '@/lib/pages/page-wire'
import { openPageRefreshed } from '../lib/open-pages'
import { PageDocument } from './page-document'

vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: 'user_me', name: 'Anna Maier' } }) }))

const ID = '00000000-0000-4000-8000-000000000010'
const BEFORE = 'Der Rohbau beginnt im Mai.\n\nDer Kran bleibt bis September.\n'
const AFTER = 'Der Rohbau beginnt am 4. Mai.\n\nDer Kran bleibt bis September.\n'
const AGENT_EDIT = { versionId: 'v-agent', beforeVersionId: 'v-before' }

const settled: PageView = {
  id: ID,
  title: 'Bauablauf',
  icon: null,
  filename: 'Bauablauf.md',
  scope: 'project',
  projectId: 'proj-1',
  folderId: null,
  markdown: BEFORE,
  contentHash: 'hash-before',
  standing: 'settled',
  draftVersionId: null,
  agentEdit: null,
  held: [],
  mayEdit: true,
  editedAt: new Date(Date.now() - 120_000).toISOString(),
  editedBy: 'Bert Huber',
  parent: null,
  siblings: [],
  children: [],
  links: [],
  linksCut: false,
  linkedFrom: [],
}
const byAgent: PageView = { ...settled, markdown: AFTER, contentHash: 'hash-after', standing: 'agent_edit', draftVersionId: 'v-agent', agentEdit: AGENT_EDIT }

interface Server {
  page: PageView
  readonly decided: unknown[]
  readonly readTexts: string[]
}

function serve(page: PageView): Server {
  const server: Server = { page, decided: [], readTexts: [] }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input), window.location.origin)
    const saved = (): Response => Response.json({ saved: { ...server.page } })
    if (pathname.endsWith('/page') && init?.method === 'PUT') {
      const { markdown } = JSON.parse(String(init.body)) as { markdown: string }
      server.page = { ...server.page, markdown, contentHash: `hash-${markdown.length}`, standing: 'typing', agentEdit: null }
      return saved()
    }
    if (pathname.endsWith('/page')) return Response.json({ page: server.page })
    if (pathname.endsWith('/decision')) {
      const asked = JSON.parse(String(init?.body)) as { act: string; ifMatch: string }
      server.decided.push(asked)
      if (asked.ifMatch !== server.page.contentHash) return Response.json({ error: 'changed', code: 'CONFLICT', details: { reason: 'edit-changed' } }, { status: 409 })
      server.page = asked.act === 'undo' ? settled : byAgent
      return saved()
    }
    if (pathname.includes('/versions/')) {
      server.readTexts.push(pathname)
      return new Response(BEFORE)
    }
    return Response.json({}, { status: 404 })
  })
  return server
}

async function open(page: PageView): Promise<{ server: Server; body: HTMLElement }> {
  const server = serve(page)
  render(
    <I18nProvider initialLocale="de">
      <PageDocument documentId={ID} openDocument={vi.fn()} />
      <Toaster />
    </I18nProvider>
  )
  return { server, body: await screen.findByTestId('page-body') }
}

const line = () => screen.queryByTestId('page-agent-edit')
const choose = async (item: 'page-agent-changes' | 'page-agent-undo'): Promise<void> => {
  await userEvent.click(screen.getByTestId('page-agent-edit'))
  await userEvent.click(await screen.findByTestId(item))
}
const marked = (body: HTMLElement): (string | null)[] => [...body.querySelectorAll('.page-block-new, .page-block-gone')].map(({ textContent }) => textContent)

beforeEach(() => vi.stubGlobal('__UI_SDK_STRICT__', true))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a page the agent changed', () => {
  it('says so in one quiet line, asks nothing and marks nothing', async () => {
    const { server, body } = await open(byAgent)
    expect(line()).toHaveTextContent(`Von ${PRODUCT_NAME} geändert, vor 2 Min.`)
    expect(screen.queryByText('Gespeichert')).not.toBeInTheDocument()
    expect(screen.queryByText(/Rückgängig|Behalten/)).not.toBeInTheDocument()
    expect(within(body).getByText('Der Rohbau beginnt am 4. Mai.')).toBeInTheDocument()
    expect(marked(body)).toEqual([])
    expect(server.readTexts).toEqual([])
    expect(screen.getByTestId('page-edited')).toHaveTextContent(`Zuletzt bearbeitet von ${PRODUCT_NAME}, vor 2 Minuten`)
  })

  it('shows the changes when asked, and hides them on the second press', async () => {
    const { server, body } = await open(byAgent)
    await choose('page-agent-changes')
    await waitFor(() => expect(marked(body)).toEqual(['Der Rohbau beginnt im Mai.', 'Der Rohbau beginnt am 4. Mai.']))
    expect(server.readTexts).toEqual([`/api/documents/${ID}/versions/v-before/content`])

    await userEvent.click(screen.getByTestId('page-agent-edit'))
    expect(await screen.findByTestId('page-agent-changes')).toHaveTextContent('Änderungen ausblenden')
    await userEvent.click(screen.getByTestId('page-agent-changes'))
    await waitFor(() => expect(marked(body)).toEqual([]))
  })

  it('marks what the agent writes next as well, while the changes are shown', async () => {
    const { server, body } = await open(byAgent)
    await choose('page-agent-changes')
    await waitFor(() => expect(marked(body)).toHaveLength(2))
    server.page = { ...byAgent, markdown: `${AFTER}\nDie Bewilligung liegt vor.\n`, contentHash: 'hash-more' }
    await act(() => openPageRefreshed(ID))
    await waitFor(() => expect(marked(body)).toEqual(['Der Rohbau beginnt im Mai.', 'Der Rohbau beginnt am 4. Mai.', 'Die Bewilligung liegt vor.']))
  })

  it('goes back to the text before it, and the toast brings the edit back', async () => {
    const { server, body } = await open(byAgent)
    await choose('page-agent-undo')
    expect(await within(body).findByText('Der Rohbau beginnt im Mai.')).toBeInTheDocument()
    await waitFor(() => expect(line()).not.toBeInTheDocument())
    expect(screen.getByTestId('page-saving')).toHaveTextContent('Gespeichert')
    expect(screen.getByTestId('page-edited')).toHaveTextContent('Zuletzt bearbeitet von Bert Huber')

    await userEvent.click(await screen.findByRole('button', { name: 'Wiederherstellen' }))
    expect(await within(body).findByText('Der Rohbau beginnt am 4. Mai.')).toBeInTheDocument()
    await waitFor(() => expect(line()).toBeInTheDocument())
    expect(server.decided).toEqual([
      { act: 'undo', ifMatch: 'hash-after' },
      { act: 'bring_back', versionId: 'v-agent', ifMatch: 'hash-before' },
    ])
  })

  it('stays as it is when somebody edited it before the undo arrived, and says why', async () => {
    const { server, body } = await open(byAgent)
    server.page = { ...settled, markdown: 'Der Rohbau beginnt am 11. Mai.\n', contentHash: 'hash-person' }
    await choose('page-agent-undo')
    expect(await screen.findByText(/inzwischen bearbeitet/)).toBeInTheDocument()
    expect(await within(body).findByText('Der Rohbau beginnt am 11. Mai.')).toBeInTheDocument()
    expect(line()).not.toBeInTheDocument()
  })

  it('no longer says so once a person has edited it', async () => {
    const { body } = await open(byAgent)
    await choose('page-agent-changes')
    await waitFor(() => expect(marked(body)).toHaveLength(2))
    const { editor } = body as HTMLElement & { editor: Editor }
    act(() => void editor.commands.insertContentAt(1, 'Achtung: '))
    await waitFor(() => expect(line()).not.toBeInTheDocument())
    expect(marked(body)).toEqual([])
    await waitFor(() => expect(screen.getByTestId('page-saving')).toHaveTextContent('Gespeichert'), { timeout: 3_000 })
    expect(line()).not.toBeInTheDocument()
  })

  it('shows its changes to somebody who may only read, without the undo', async () => {
    await open({ ...byAgent, mayEdit: false })
    expect(screen.getByTestId('page-saving')).toHaveTextContent('Sie können diese Seite lesen.')
    await userEvent.click(screen.getByTestId('page-agent-edit'))
    expect(await screen.findByTestId('page-agent-changes')).toBeInTheDocument()
    expect(screen.queryByTestId('page-agent-undo')).not.toBeInTheDocument()
  })
})

describe('a page that is open while the agent writes', () => {
  it('changes in place, and offers to show or undo it', async () => {
    const { server, body } = await open(settled)
    const kept = within(body).getByText('Der Kran bleibt bis September.')
    expect(line()).not.toBeInTheDocument()
    server.page = byAgent
    await act(() => openPageRefreshed(ID))
    expect(await within(body).findByText('Der Rohbau beginnt am 4. Mai.')).toBeInTheDocument()
    expect(within(body).getByText('Der Kran bleibt bis September.')).toBe(kept)
    expect(line()).toBeInTheDocument()
  })
})

describe('a page the agent wrote from scratch', () => {
  it('only says who wrote it, at its foot', async () => {
    await open({ ...byAgent, agentEdit: { ...AGENT_EDIT, beforeVersionId: null } })
    expect(line()).not.toBeInTheDocument()
    expect(screen.getByTestId('page-saving')).toHaveTextContent('Gespeichert')
    expect(screen.getByTestId('page-edited')).toHaveTextContent(`Von ${PRODUCT_NAME} geschrieben, vor 2 Minuten`)
  })
})
