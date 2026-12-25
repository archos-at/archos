import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import type { StoredAction } from '@/lib/conversations/message-provenance'
import { foldRows, type WorkRow } from '../../lib/work-list'
import { RoundCalls } from './WorkList'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/app/personal/chat', useSearchParams: () => new URLSearchParams() }))
const peek = vi.hoisted(() => vi.fn(async (_target: unknown) => true))
vi.mock('@/features/documents/lib/open-filed-document', () => ({ openDocumentPeek: peek, openFiledDocument: vi.fn() }))
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: toastError }) }))

const step = (id: string, fields: Partial<StoredAction>, running = false): WorkRow => ({
  id,
  running,
  callIds: [],
  looks: [],
  action: { verb: 'workspace', status: running ? 'running' : 'ok', target: 'wiki-add', title: 'Dachaufbauten', documentId: 'd-1', ...fields },
})

const show = (rows: WorkRow[]) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <RoundCalls round={{ round: 1, rows, more: [], strayLooks: [], running: false }} />
    </I18nProvider>
  )

beforeEach(() => {
  peek.mockClear()
  toastError.mockClear()
})

describe('the step of a page', () => {
  it('names the page and opens it where it lies now', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ document: { id: 'd-1', filename: 'Dachaufbauten.md', projectId: 'p1' } }))
    show([step('a', {})])
    await userEvent.click(screen.getByRole('button', { name: /Seite „Dachaufbauten“/ }))
    await waitFor(() => expect(peek).toHaveBeenCalledWith({ documentId: 'd-1', source: 'project', projectId: 'p1' }))
  })

  it('says so when the page is gone', async () => {
    vi.stubGlobal('fetch', async () => Response.json({}, { status: 404 }))
    show([step('a', { target: 'wiki-edit' })])
    await userEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Diese Seite gibt es nicht mehr, oder Sie haben keinen Zugriff darauf.'))
    expect(peek).not.toHaveBeenCalled()
  })

  it('names a page that is being made and leads nowhere yet', () => {
    show([step('a', { documentId: undefined }, true)])
    expect(screen.getByTestId('work-row')).toHaveTextContent('Legt die Seite „Dachaufbauten“ an')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('leads nowhere when the page was not made', () => {
    show([step('a', { status: 'error' })])
    expect(screen.queryByTestId('work-row-open')).toBeNull()
  })

  it('keeps many edits of one page on one line with its name, and two pages on two', () => {
    const edits = ['a', 'b', 'c'].map((id) => step(id, { target: 'wiki-edit' }))
    show(foldRows([...edits, ...['d', 'e', 'f'].map((id) => step(id, { target: 'wiki-edit', title: 'Keller', documentId: id }))]))
    const rows = screen.getAllByTestId('work-row').map((row) => row.textContent)
    expect(rows).toHaveLength(4)
    expect(rows[0]).toContain('„Dachaufbauten“')
    expect(rows[0]).toContain('3')
  })
})
