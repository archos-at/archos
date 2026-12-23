import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { getLocale } from '@/i18n/server'
import { getLegalDocument } from '@/lib/legal'
import LegalPage from './page'

describe('the list of service providers', () => {
  it('puts every value under the name of its column, so that none lies beyond the edge of a narrow window', async () => {
    render(await LegalPage({ params: Promise.resolve({ slug: 'subprocessors' }) }))
    const tables = getLegalDocument(await getLocale(), 'subprocessors').sections.flatMap(({ table }) => (table ? [table] : []))
    const shown = screen.getAllByTestId('legal-record').map((record) => [
      within(record).getByRole('heading').textContent,
      ...within(record).getAllByRole('term').map((term) => [term.textContent, term.nextElementSibling?.textContent]),
    ])
    expect(shown).toEqual(tables.flatMap(({ headers, rows }) => rows.map(([name, ...values]) => [name, ...values.map((value, at) => [headers[at + 1], value])])))
  })
})
