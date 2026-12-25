import { render, screen, waitFor } from '@/test-utils'
import { within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { InputArea } from './InputArea'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx,.txt,.md',
      acceptedMimeTypes: ['application/pdf', 'text/plain', 'text/markdown'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

const mockSendMessage = vi.fn()
vi.mock('@/features/chat', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/chat')>()
  return {
    ...actual,
    useWebSocketChat: () => ({
      sendMessage: mockSendMessage,
      isLoading: false,
      respondToInteraction: vi.fn(),
      pendingInteraction: null,
      noteSendIntent: vi.fn(),
    }),
  }
})

const listInvocableSkills = vi.fn()
vi.mock('@/adapters/api/skills-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/adapters/api/skills-client')>()),
  listInvocableSkills: (...args: unknown[]) => listInvocableSkills(...args),
}))

const SKILLS = [
  {
    name: 'oib-brandschutz',
    description: 'Prüft Brandschutz nach OIB-RL 2. Bei Anfragen zu Fluchtwegen.',
    origin: 'org' as const,
  },
  {
    name: 'projekt-zusammenfassung',
    description: 'Fasst den Projektstand zusammen.',
    origin: 'org' as const,
  },
]

beforeEach(() => {
  mockSendMessage.mockReset()
  mockSendMessage.mockReturnValue(true)
  listInvocableSkills.mockReset()
  listInvocableSkills.mockResolvedValue(SKILLS)
})

const composer = () => screen.getByRole('textbox')

const option = async (name: string): Promise<HTMLElement> => {
  const picker = await screen.findByTestId('slash-command-picker')
  const row = picker.querySelector<HTMLElement>(`[data-skill-name="${name}"]`)
  if (!row) throw new Error(`no picker row for ${name}`)
  return row
}

describe('the composer’s / invocation', () => {
  test('opens the picker on a leading slash and lists name + description', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), '/')

    const picker = await screen.findByTestId('slash-command-picker')
    expect(await option('oib-brandschutz')).toBeInTheDocument()
    expect(picker).toHaveTextContent('Bei Anfragen zu Fluchtwegen.')
  })

  test('lists the skills after a slash was deleted before the first answer came', async () => {
    listInvocableSkills.mockImplementationOnce(() => new Promise(() => undefined))
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), '/{Backspace}')
    await waitFor(() => expect(screen.queryByTestId('slash-command-picker')).not.toBeInTheDocument())
    await user.type(composer(), '/')

    await waitFor(async () => expect(await option('oib-brandschutz')).toBeInTheDocument())
  })

  test('asks again at the next slash when the skills could not be read', async () => {
    listInvocableSkills.mockRejectedValueOnce(new Error('503'))
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), '/')
    await waitFor(() => expect(screen.queryByTestId('slash-command-picker')).not.toBeInTheDocument())
    await user.type(composer(), 'o')
    expect(listInvocableSkills).toHaveBeenCalledTimes(1)
    await user.clear(composer())
    await user.type(composer(), '/')

    await waitFor(async () => expect(await option('oib-brandschutz')).toBeInTheDocument())
  })

  test('does not open mid-sentence — slashes are ordinary punctuation here', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), 'Gilt OIB-RL 2/3 noch?')

    expect(screen.queryByTestId('slash-command-picker')).not.toBeInTheDocument()
    expect(listInvocableSkills).not.toHaveBeenCalled()
  })

  test('picking a skill inserts the token, and the token is all that is sent', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), '/oib')
    await screen.findByTestId('slash-command-picker')
    await user.click(await option('oib-brandschutz'))

    await waitFor(() => expect(composer()).toHaveValue('/oib-brandschutz '))
    expect(await screen.findByTestId('invoked-skill-chip')).toBeInTheDocument()

    await user.type(composer(), 'Stiegenhaus prüfen')
    await user.click(screen.getByRole('button', { name: /send message/i }))

    expect(mockSendMessage).toHaveBeenCalledWith('/oib-brandschutz Stiegenhaus prüfen')
  })

  test('deleting the token takes the skill reference back off the message', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), '/oib')
    await screen.findByTestId('slash-command-picker')
    await user.click(await option('oib-brandschutz'))
    await screen.findByTestId('invoked-skill-chip')

    await user.clear(composer())
    await user.type(composer(), 'Was gilt für Fluchtwege?')

    await waitFor(() =>
      expect(screen.queryByTestId('invoked-skill-chip')).not.toBeInTheDocument(),
    )
    await user.click(screen.getByRole('button', { name: /send message/i }))

    expect(mockSendMessage).toHaveBeenCalledWith('Was gilt für Fluchtwege?')
  })

  test('the remove control drops the skill but keeps what was typed', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), '/oib')
    await screen.findByTestId('slash-command-picker')
    await user.click(await option('oib-brandschutz'))
    await user.type(composer(), 'Stiegenhaus prüfen')

    const chip = await screen.findByTestId('invoked-skill-chip')
    await user.click(within(chip).getByRole('button'))

    await waitFor(() => expect(composer()).toHaveValue('Stiegenhaus prüfen'))
  })

  test('a message that merely starts with a slash is sent as written', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), '/etc/hosts ist gemeint')
    await user.click(screen.getByRole('button', { name: /send message/i }))

    expect(mockSendMessage).toHaveBeenCalledWith('/etc/hosts ist gemeint')
  })
})
