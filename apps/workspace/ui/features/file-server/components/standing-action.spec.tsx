import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { StandingAction } from './standing-action'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/app' }))

describe('the button that copies a file into the project', () => {
  it('keeps its picture where a phone has no room for its word', () => {
    const markup = renderToString(
      <I18nProvider initialLocale="en">
        <StandingAction projectId="p1" name="EG.pdf" standing={{ inProject: null, running: false, problem: null, keep: vi.fn(), keepElsewhere: null }} />
      </I18nProvider>
    )
    const [button = '', picture = ''] = markup.match(/<button[^>]*>(<span[^>]*><svg)/) ?? []
    expect(picture).not.toBe('')
    expect(picture).not.toContain('sr-only')
    expect(button).not.toContain('span]:sr-only')
    expect(markup).toMatch(/<span class="[^"]*@max-md:sr-only[^"]*"><span/)
  })
})
