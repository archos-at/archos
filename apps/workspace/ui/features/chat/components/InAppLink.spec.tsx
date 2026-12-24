import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { AnswerCitations } from './AnswerCitations'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => '/app/personal/chat',
  useSearchParams: () => new URLSearchParams(),
}))
const peek = vi.hoisted(() => vi.fn(async (_target: unknown) => true))
vi.mock('@/features/documents/lib/open-filed-document', () => ({ openDocumentPeek: peek, openFiledDocument: vi.fn() }))
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: toastError, success: vi.fn() }) }))

const DOC = '11111111-1111-4111-8111-111111111111'
const HREF = `/app/projects/p1/files?doc=${DOC}`

const answered = (content: string): HTMLElement => {
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <AnswerCitations documents={[]} anchorPrefix="src-l-">
        <MarkdownRenderer content={content} />
      </AnswerCitations>
    </I18nProvider>
  )
  return screen.getByRole('link', { name: 'Dachaufbauten' })
}

beforeEach(() => {
  push.mockClear()
  peek.mockClear()
  peek.mockResolvedValue(true)
  toastError.mockClear()
})
afterEach(() => vi.unstubAllGlobals())

describe('a link in an answer to a page or document of the workspace', () => {
  it.each([
    ['as a path', HREF],
    ['with the host it runs on', `${window.location.origin}${HREF}`],
  ])('opens in place when written %s', async (_name, href) => {
    const link = answered(`Siehe [Dachaufbauten](${href}).`)
    expect(link).toHaveAttribute('href', HREF)
    expect(link).not.toHaveAttribute('target')
    await userEvent.click(link)
    expect(peek).toHaveBeenCalledWith({ documentId: DOC, source: 'project', projectId: 'p1' })
    expect(push).not.toHaveBeenCalled()
  })

  it('says so when the page is gone, and stays in the chat', async () => {
    peek.mockResolvedValue(false)
    vi.stubGlobal('fetch', async () => Response.json({}, { status: 404 }))
    await userEvent.click(answered(`[Dachaufbauten](${HREF})`))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Dieses Dokument gibt es nicht mehr, oder Sie haben keinen Zugriff darauf.'))
    expect(push).not.toHaveBeenCalled()
  })

  it.each([
    ['another site that looks alike', `https://elsewhere.example${HREF}`],
    ['this host outside the app', `${window.location.origin}/hilfe`],
  ])('leaves %s a link that opens a tab', (_name, href) => {
    const link = answered(`[Dachaufbauten](${href})`)
    expect(link).toHaveAttribute('href', href)
    expect(link).toHaveAttribute('target', '_blank')
  })
})
