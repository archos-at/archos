import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { ConnectAgentCard } from './connect-agent-card'
import { CONNECT_AGENT_FIXTURES as F } from './fixtures'

const GUIDE = 'https://example.test/guide'
const URL_OK = F.ready.url

describe('ConnectAgentCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('ready: each client tab shows its own snippet built from the address', async () => {
    render(<ConnectAgentCard state={F.ready} guideHref={GUIDE} />)

    await userEvent.click(screen.getByRole('tab', { name: 'Claude Code' }))
    expect(screen.getByText(`claude mcp add --transport http workspace ${URL_OK}`)).toBeInTheDocument()
    expect(screen.getByText('Start Claude Code, type /mcp and choose workspace.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Cursor' }))
    expect(screen.getByText(/"mcpServers"/)).toHaveTextContent(`"url": "${URL_OK}"`)
  })

  test('org disabled: a calm notice, no address, member is pointed to an administrator', () => {
    render(<ConnectAgentCard state={F.orgDisabledMember} guideHref={GUIDE} />)

    expect(screen.getByTestId('connect-agent-notice')).toHaveTextContent('Not switched on for your organization yet')
    expect(screen.getByText(/Ask an administrator/)).toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.queryByText(/api\/mcp/)).not.toBeInTheDocument()
  })

  test('org disabled: an administrator is told what switching it on means', () => {
    render(<ConnectAgentCard state={F.orgDisabledAdmin} guideHref={GUIDE} />)

    expect(screen.getByText(/lets every member connect their own assistant/)).toBeInTheDocument()
    expect(screen.queryByText(/Ask an administrator/)).not.toBeInTheDocument()
  })

  test('not configured: says so, names no environment variable', () => {
    render(<ConnectAgentCard state={F.notConfigured} guideHref={GUIDE} />)

    const notice = screen.getByTestId('connect-agent-notice')
    expect(notice).toHaveTextContent('Not available on this installation')
    expect(notice).not.toHaveTextContent(/WORKOS|AUTHKIT/i)
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
  })
})
