import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { WorkModeView } from '@/lib/autonomy/wire'

const client = vi.hoisted(() => ({ readWorkMode: vi.fn(), saveWorkMode: vi.fn(), saveOfficeWorkMode: vi.fn() }))
vi.mock('@/adapters/api/work-mode-client', () => client)
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

import { OfficeWorkModeCard } from './office-work-mode-card'
import { WorkModeSwitch } from './work-mode-switch'

const view = (over: Partial<WorkModeView> = {}): WorkModeView => ({ mode: 'ask', allowed: true, backToAsking: false, ...over })
const Shown = ({ running = false, conversationId = 'conv-1' }: { running?: boolean; conversationId?: string }) => (
  <I18nProvider initialLocale="de" fixedLocale>
    <WorkModeSwitch conversationId={conversationId} turnRunning={running} />
  </I18nProvider>
)
const trigger = () => screen.findByTestId('work-mode-trigger')
const modeShown = async () => (await trigger()).dataset.mode
const open = async () => fireEvent.click(await trigger())
const option = (name: RegExp) => screen.findByRole('radio', { name })

beforeEach(() => {
  vi.clearAllMocks()
  client.readWorkMode.mockResolvedValue(view())
})
afterEach(cleanup)

describe('the switch in the composer', () => {
  it('says which one is in force, and in a sentence what the other does', async () => {
    render(<Shown />)
    expect((await trigger()).textContent).toBe('Erst fragen')
    await open()
    expect((await option(/Erst fragen/)).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText(/Was sicher ist und sich zurücknehmen lässt, geschieht gleich/)).toBeTruthy()
  })

  it('is switched with one press and kept by the server', async () => {
    client.saveWorkMode.mockResolvedValue(view({ mode: 'report' }))
    render(<Shown />)
    await open()
    fireEvent.click(await option(/Machen und berichten/))
    await waitFor(async () => expect(await modeShown()).toBe('report'))
    expect(client.saveWorkMode).toHaveBeenCalledWith('report')
  })

  it('goes back and says so when it could not be kept', async () => {
    client.saveWorkMode.mockRejectedValue(new Error('down'))
    render(<Shown />)
    await open()
    fireEvent.click(await option(/Machen und berichten/))
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(await modeShown()).toBe('ask')
  })

  it('cannot be switched on where the office switched it off, and says who did', async () => {
    client.readWorkMode.mockResolvedValue(view({ mode: 'report', allowed: false }))
    render(<Shown />)
    expect(await modeShown()).toBe('ask')
    await open()
    expect((await option(/Machen und berichten/)).hasAttribute('disabled')).toBe(true)
    expect(screen.getByText(/Ihr Büro hat/)).toBeTruthy()
  })

  it('shows that a chat went back to asking, why, and lets the person switch again', async () => {
    client.readWorkMode.mockResolvedValue(view({ mode: 'report', backToAsking: true }))
    client.saveWorkMode.mockResolvedValue(view({ mode: 'report' }))
    render(<Shown />)
    expect(await modeShown()).toBe('ask')
    await open()
    expect(await screen.findByText(/Dieser Chat fragt wieder/)).toBeTruthy()
    fireEvent.click(await option(/Machen und berichten/))
    await waitFor(async () => expect(await modeShown()).toBe('report'))
  })

  it('looks again when a turn ends, when the chat changes and when the person comes back to the window', async () => {
    const { rerender } = render(<Shown />)
    await trigger()
    rerender(<Shown running />)
    expect(client.readWorkMode).toHaveBeenCalledTimes(1)
    client.readWorkMode.mockResolvedValue(view({ mode: 'report' }))
    rerender(<Shown />)
    await waitFor(async () => expect(await modeShown()).toBe('report'))
    rerender(<Shown conversationId="conv-2" />)
    await waitFor(() => expect(client.readWorkMode).toHaveBeenLastCalledWith('conv-2'))
    const before = client.readWorkMode.mock.calls.length
    fireEvent.focus(window)
    expect(client.readWorkMode.mock.calls.length).toBe(before + 1)
  })

  it('lets no slow read undo a choice made after it', async () => {
    render(<Shown />)
    await trigger()
    let late: (held: WorkModeView) => void = () => undefined
    client.readWorkMode.mockReturnValue(new Promise((resolve) => (late = resolve)))
    await open()
    client.saveWorkMode.mockResolvedValue(view({ mode: 'report' }))
    fireEvent.click(await option(/Machen und berichten/))
    await waitFor(() => expect(client.saveWorkMode).toHaveBeenCalled())
    late(view())
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(await modeShown()).toBe('report')
  })
})

describe('the office’s switch', () => {
  const card = (canEdit: boolean) =>
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <OfficeWorkModeCard canEdit={canEdit} initial />
      </I18nProvider>
    )

  it('is kept, and goes back when it could not be', async () => {
    client.saveOfficeWorkMode.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('down'))
    card(true)
    const on = screen.getByRole('switch')
    fireEvent.click(on)
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(on.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(on)
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(on.getAttribute('aria-checked')).toBe('false')
  })

  it('is read-only for whoever may not change the office', () => {
    card(false)
    expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(true)
  })
})
