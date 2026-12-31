import { describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import userEvent from '@testing-library/user-event'

import { render, screen } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { FilesHeaderControls } from './files-header-controls'

function german(ui: ReactElement): ReturnType<typeof render> {
  return render(
    <I18nProvider initialLocale="de">
      {ui}
    </I18nProvider>
  )
}

function controls(
  search: { placeholder?: string; onSubmit: () => void; value?: string; onStepIn?: () => void },
  phone = false,
  neighbours: { filter?: () => ReactElement; add?: ReactElement } = {}
): ReactElement {
  return (
    <FilesHeaderControls
      phone={phone}
      view="list"
      onViewChange={() => {}}
      renderFilter={neighbours.filter ?? (() => null)}
      add={neighbours.add}
      search={{ value: search.value ?? '', onChange: () => {}, onSubmit: search.onSubmit, onClear: () => {}, onStepIn: search.onStepIn, placeholder: search.placeholder }}
    />
  )
}

describe('FilesHeaderControls', () => {
  it('says in the field where it searches, and Enter searches there: no window (KAN-86)', async () => {
    const onSubmit = vi.fn()
    german(controls({ placeholder: 'In der Projektablage suchen …', onSubmit, value: 'EP-03' }))
    const field = screen.getByRole('textbox', { name: 'Dateien durchsuchen' })
    expect(field).toHaveAttribute('placeholder', 'In der Projektablage suchen …')
    expect(screen.queryByRole('button', { name: 'Suche' })).toBeNull()
    await userEvent.type(field, '{Enter}')
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })
  it('steps from the search into the results with the arrow down', async () => {
    const onStepIn = vi.fn()
    german(controls({ onSubmit: vi.fn(), value: 'EP-03', onStepIn }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Dateien durchsuchen' }), '{ArrowDown}')
    expect(onStepIn).toHaveBeenCalledTimes(1)
  })
})
