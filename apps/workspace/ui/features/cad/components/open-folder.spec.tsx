import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { change, fakeCadClient, REACHING_ROWS, REACHING_STEPS, SCENES } from '@/app/dev/_fixtures/cad'
import { I18nProvider } from '@/i18n'
import { CadClientProvider } from '../hooks/client-context'
import { StepsThatRan } from './change-steps'

const FILE = '\\\\buero-server\\austausch\\Statik\\Lindengasse 12.ifc'

function steps(status: 'applied' | 'applying', reveal = vi.fn(() => Promise.resolve())) {
  const shown = change(status, { id: 'c1', changes: REACHING_ROWS, rehearsed: false, unrehearsed: REACHING_STEPS })
  render(
    <I18nProvider initialLocale="de">
      <CadClientProvider value={{ ...fakeCadClient(Object.values(SCENES)[0]), reveal }}>
        <StepsThatRan change={shown} />
      </CadClientProvider>
    </I18nProvider>
  )
  return { reveal, projectId: shown.projectId }
}

describe('the folder of a file a change wrote', () => {
  it('opens from the finished card, for the written file alone', async () => {
    const { reveal, projectId } = steps('applied')
    await userEvent.click(screen.getByRole('button', { name: 'Ordner öffnen' }))
    expect(reveal).toHaveBeenCalledExactlyOnceWith(projectId, 'c1', FILE)
  })

  it('is not offered before the file is there', () => {
    steps('applying')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('says where the file is when the folder does not open', async () => {
    steps('applied', vi.fn(() => Promise.reject(new Error('offline'))))
    await userEvent.click(screen.getByRole('button'))
    expect(await screen.findByText(/Der Ordner ließ sich nicht öffnen/)).toBeTruthy()
  })
})
