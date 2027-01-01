import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { ConnectAgentCard } from './connect-agent-card'
import { AppConfigProvider, type AppConfig } from '@/shared/context'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { CONNECT_AGENT_FIXTURES as F } from './fixtures'

const URL_OK = F.ready.url
const APP_CONFIG: AppConfig = { authRequired: false, fileUpload: getFileUploadConfigFromEnv({}), publicSiteUrl: 'https://site.example.test' }

describe('ConnectAgentCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('ready: each client tab shows its own snippet built from the address', async () => {
    render(<ConnectAgentCard state={F.ready} />)

    await userEvent.click(screen.getByRole('tab', { name: 'Claude Code' }))
    expect(screen.getByText(`claude mcp add --transport http workspace ${URL_OK}`)).toBeInTheDocument()
    expect(screen.getByText('Start Claude Code, type /mcp and choose workspace.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Cursor' }))
    expect(screen.getByText(/"mcpServers"/)).toHaveTextContent(`"url": "${URL_OK}"`)
  })

  test('org disabled: a calm notice, no address, member is pointed to an administrator', () => {
    render(<ConnectAgentCard state={F.orgDisabledMember} />)

    expect(screen.getByTestId('connect-agent-notice')).toHaveTextContent('Not switched on for your organization yet')
    expect(screen.getByText(/Ask an administrator/)).toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.queryByText(/api\/mcp/)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'What your agent can do' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  test('not configured: says so, names no environment variable', () => {
    render(<ConnectAgentCard state={F.notConfigured} />)

    const notice = screen.getByTestId('connect-agent-notice')
    expect(notice).toHaveTextContent('Your own assistants are not switched on')
    expect(notice).not.toHaveTextContent(/WORKOS|AUTHKIT/i)
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
  })

  test('ready: links the public page about assistants, and nothing without a public site', () => {
    const { unmount } = render(
      <AppConfigProvider config={APP_CONFIG}>
        <ConnectAgentCard state={F.ready} />
      </AppConfigProvider>
    )
    expect(screen.getByRole('link', { name: 'More about assistants' })).toHaveAttribute(
      'href',
      'https://site.example.test/en/claude-and-chatgpt-for-architecture-firms/'
    )
    unmount()

    render(<ConnectAgentCard state={F.ready} />)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})
