import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { ServerFileViewer } from './server-file-viewer'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/app' }))

afterEach(() => vi.unstubAllGlobals())

describe('a file of the office’s server, opened by its own address', () => {
  it('is in the first page the server sends, where there is no browser yet', () => {
    vi.stubGlobal('document', undefined)
    const page = () =>
      renderToString(
        <I18nProvider initialLocale="de">
          <ServerFileViewer projectId="p1" path="/server/Lindengasse/EG.pdf" open standing={null} steps={null} onDownload={vi.fn()} onClose={vi.fn()} onFailed={vi.fn()} />
        </I18nProvider>
      )
    expect(page).not.toThrow()
  })
})
