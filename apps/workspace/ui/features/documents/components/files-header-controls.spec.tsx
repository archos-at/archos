import { describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import userEvent from '@testing-library/user-event'

import { render, screen } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { FilesHeaderControls } from './files-header-controls'

function german(ui: ReactElement): ReturnType<typeof render> {
  return render(
    <I18nProvider initialLocale="de" fixedLocale>
      {ui}
    </I18nProvider>
  )
}

function controls(
  search: { placeholder?: string; onSubmit: () => void; value?: string },
  phone = false,
  neighbours: { filter?: (compact: boolean) => ReactElement; upload?: ReactElement } = {}
): ReactElement {
  return (
    <FilesHeaderControls
      phone={phone}
      view="list"
      onViewChange={() => {}}
      renderFilter={neighbours.filter ?? (() => null)}
      upload={neighbours.upload}
      search={{ value: search.value ?? '', onChange: () => {}, onSubmit: search.onSubmit, onClear: () => {}, placeholder: search.placeholder }}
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
})
