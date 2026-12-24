import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { DocumentArchiveAction } from './document-archive-action'

describe('DocumentArchiveAction', () => {
  it('does not archive on the first click', async () => {
    const onArchive = vi.fn()
    render(<DocumentArchiveAction filename="Aktenvermerk.pdf" onArchive={onArchive} />)

    await userEvent.click(screen.getByTestId('document-lifecycle-archive'))

    expect(onArchive).not.toHaveBeenCalled()
    expect(await screen.findByTestId('document-archive-consequences')).toBeInTheDocument()
  })

  it.each(['de', 'en'] as const)('speaks of a page, not of a file (%s)', async (locale) => {
    render(
      <I18nProvider initialLocale={locale} fixedLocale>
        <DocumentArchiveAction compact isPage filename="Bemusterung" onArchive={vi.fn()} />
      </I18nProvider>
    )
    const word = locale === 'de' ? /Seite/ : /page/
    const file = locale === 'de' ? /Datei(?!liste)/ : /\bfile (?!list)/
    expect(screen.getByTestId('document-lifecycle-archive')).toHaveTextContent(word)
    await userEvent.click(screen.getByTestId('document-lifecycle-archive'))
    const consequences = await screen.findByTestId('document-archive-consequences')
    expect(consequences).toHaveTextContent(word)
    expect(consequences.textContent).not.toMatch(file)
  })
})
