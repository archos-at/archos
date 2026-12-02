import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { I18nProvider } from '@/i18n'
import { SelectionBar } from './selection-bar'

function renderBar(onCopy?: () => void) {
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <SelectionBar count={2} total={5} canMove onSelectAll={() => {}} onMove={() => {}} onCopy={onCopy} onDone={() => {}} />
    </I18nProvider>
  )
}

describe('SelectionBar — copying', () => {
  it('offers „Kopieren nach …“ beside the move, and in the overflow a phone shows', () => {
    const onCopy = vi.fn()
    renderBar(onCopy)
    const press = screen.getByTestId('selection-copy')
    expect(press).toHaveTextContent('Kopieren nach …')
    fireEvent.click(press)
    expect(onCopy).toHaveBeenCalledOnce()
    expect(screen.getByTestId('selection-more')).toBeInTheDocument()
  })

  it('offers no copy for a selection that cannot be copied', () => {
    renderBar()
    expect(screen.queryByTestId('selection-copy')).not.toBeInTheDocument()
    expect(screen.queryByTestId('selection-more')).not.toBeInTheDocument()
  })
})
