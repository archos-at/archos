import { useState, type ReactElement, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'

import { render, screen, waitFor } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { SuggestSourceProvider, type SuggestSource } from '../hooks/use-filter-suggestions'
import { EMPTY_SEARCH_STATE, type SearchUrlState } from '../lib/search-url'
import { PartyNameFilter, SearchFilterForm } from './search-filter-form'

function form(onChange = vi.fn()) {
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <SearchFilterForm state={EMPTY_SEARCH_STATE} onChange={onChange} defaultOpen />
    </I18nProvider>
  )
  return onChange
}

describe('completions from the documents', () => {
  const source = vi.fn<SuggestSource>(async (question) =>
    question.dimension === 'party'
      ? [{ value: 'Atelier Lindner ZT GmbH', label: 'Atelier Lindner ZT GmbH', count: 14 }]
      : question.dimension === 'scale'
        ? [
            { value: '1:100', label: '1:100', count: 9 },
            { value: '1:50', label: '1:50', count: 2 },
          ]
        : []
  )

  function withSource(children: ReactNode) {
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <SuggestSourceProvider value={source}>{children}</SuggestSourceProvider>
      </I18nProvider>
    )
  }

  it('offers the party names the office holds, with counts, and taking one adds it as typed by the documents', async () => {
    const onChange = vi.fn()
    withSource(<PartyNameFilter state={EMPTY_SEARCH_STATE} onChange={onChange} />)
    await userEvent.type(screen.getByTestId('filter-party-name'), 'lind')
    await waitFor(() => expect(source).toHaveBeenLastCalledWith({ dimension: 'party', prefix: 'lind' }, expect.any(AbortSignal)))
    const option = await screen.findByRole('option', { name: /Atelier Lindner ZT GmbH/ })
    expect(option).toHaveTextContent('14')
    await userEvent.click(option)
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ filters: { currentOnly: true, parties: [{ name: 'Atelier Lindner ZT GmbH' }] } }))
  })

  it('completes the entry being typed in a list field, and leaves out the values already in it', async () => {
    const onChange = vi.fn()
    withSource(<SearchFilterForm state={EMPTY_SEARCH_STATE} onChange={onChange} defaultOpen />)
    await userEvent.type(screen.getByTestId('filter-scale'), '1:100, 1')
    const options = await screen.findAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual(['1:502'])
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ filters: { currentOnly: true, scale: ['1:100', '1:50'] } }))
  })
})

describe('SearchFilterForm', () => {
  it('never greys out „Hinzufügen“: a press with nothing typed says what is missing, a value adds the Angabe', async () => {
    const onChange = form()
    const add = screen.getByTestId('filter-fact-add')
    expect(add).toBeEnabled()
    await userEvent.click(add)
    expect(screen.getByText('Bitte einen Wert eingeben.')).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()

    await userEvent.type(screen.getByTestId('filter-fact-value'), '4')
    expect(screen.queryByText('Bitte einen Wert eingeben.')).not.toBeInTheDocument()
    await userEvent.click(add)
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ filters: { currentOnly: true, facts: [{ key: 'building_class', equals: '4' }] } }))
  })

  it('asks again about a number whose separator could mean either, instead of filtering by a thousandth', async () => {
    const onChange = form()
    await userEvent.click(screen.getByRole('combobox', { name: 'Welche Angabe' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Bruttogrundfläche' }))
    const min = screen.getByTestId('filter-fact-min')
    for (const typed of ['1.200', '1.200,50', 'viel']) {
      await userEvent.clear(min)
      await userEvent.type(min, typed)
      await userEvent.click(screen.getByTestId('filter-fact-add'))
      expect(screen.getByRole('alert')).toBeInTheDocument()
      expect(min).toHaveAttribute('aria-invalid', 'true')
    }
    expect(onChange).not.toHaveBeenCalled()

    await userEvent.clear(min)
    await userEvent.type(min, '1200,5{Enter}')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ filters: { currentOnly: true, facts: [{ key: 'gross_floor_area', min: 1200.5 }] } }))
  })

  function pages(initial: SearchUrlState, onChange: (next: SearchUrlState) => void) {
    function Form(): ReactElement {
      const [state, setState] = useState(initial)
      return (
        <>
          <button type="button" onClick={() => setState(EMPTY_SEARCH_STATE)}>
            chip
          </button>
          <SearchFilterForm
            state={state}
            onChange={(next) => {
              setState(next)
              onChange(next)
            }}
            defaultOpen
          />
        </>
      )
    }
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <Form />
      </I18nProvider>
    )
  }

  it('empties the page fields with the filter, so leaving one never brings the filter back', async () => {
    const onChange = vi.fn()
    pages({ ...EMPTY_SEARCH_STATE, filters: { currentOnly: true, pages: { min: 5 } } }, onChange)
    const min = screen.getByRole('textbox', { name: 'Seiten Min.' })
    expect(min).toHaveValue('5')
    await userEvent.click(screen.getByRole('button', { name: 'chip' }))
    expect(min).toHaveValue('')
    await userEvent.click(min)
    await userEvent.tab()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('goes on to the upper bound while the lower one is taken over, and keeps the filter as it was while a number cannot be read', async () => {
    const onChange = vi.fn()
    pages(EMPTY_SEARCH_STATE, onChange)
    const min = screen.getByRole('textbox', { name: 'Seiten Min.' })
    const max = screen.getByRole('textbox', { name: 'Seiten Max.' })
    await userEvent.type(min, '5')
    await userEvent.tab()
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ filters: { currentOnly: true, pages: { min: 5 } } }))
    expect(max).toHaveFocus()
    await userEvent.type(max, '7.200')
    await userEvent.tab()
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(max).toHaveValue('7.200')
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})
