import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, within } from '@/test-utils'

const api = vi.hoisted(() => ({ readInvitation: vi.fn() }))
vi.mock('@/adapters/api/file-server-client', () => api)

import { ApiRequestError } from '@/adapters/api/api-error'
import { OPERATOR } from '@/lib/brand'
import { LINK_USED } from '@/lib/file-server/wire'
import { formatDate } from '@/lib/format'
import { INVITATION } from '../fixtures'
import { ConnectByLink } from './connect-by-link'

const CODE = '7K3QD-M9XTB-4RWHZ-P2VCE'

function open(fragment: string, downloadFailed = false): void {
  window.history.replaceState(null, '', `/connect-server${fragment}`)
  render(<ConnectByLink downloadFailed={downloadFailed} />)
}

async function openFacts(): Promise<HTMLElement> {
  await userEvent.click(await screen.findByTestId('connect-by-link-facts-open'))
  return screen.findByTestId('connect-by-link-facts')
}

beforeEach(() => {
  api.readInvitation.mockReset().mockResolvedValue(INVITATION)
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')
})
afterEach(() => window.history.replaceState(null, '', '/'))

describe('the page of a link to connect the office’s server', () => {
  it('names the office and hands out the program with the code of the link, sent in a form', async () => {
    open(`#code=${CODE}`)
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Berger Architekten would like to connect its office server')
    expect(api.readInvitation).toHaveBeenCalledWith(CODE, expect.anything())
    const form = screen.getByTestId('file-server-download').closest('form')!
    expect(form).toHaveFormValues({ code: CODE })
    expect(form.getAttribute('action')).toBe(`/api/file-server/invitation/windows#code=${CODE}`)
    fireEvent.submit(form)
    expect(screen.getByTestId('connect-by-link-said')).toHaveTextContent('Now open the downloaded file.')
  })

  it('says that a server took the link, also to whoever comes back from installing it', async () => {
    open(`#code=${CODE}`)
    await screen.findByTestId('connect-by-link-lead')
    api.readInvitation.mockRejectedValue(new ApiRequestError('used', 409, LINK_USED))
    fireEvent.focus(window)
    expect(api.readInvitation).toHaveBeenCalledTimes(1)
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31_000)
    fireEvent.focus(window)
    expect(await screen.findByTestId('connect-by-link-done')).toHaveTextContent('There is nothing left to do here')
    expect(screen.queryByTestId('connect-by-link-facts-open')).toBeNull()
    now.mockRestore()
  })

  it('hands a line for the terminal on to somebody else by e-mail', async () => {
    const written = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(decodeURIComponent(this.href)).toContain(`/connect-server#code=${CODE}`)
    })
    open(`#code=${CODE}`)
    await screen.findByTestId('connect-by-link-lead')
    expect(screen.queryByTestId('file-server-hand-on')).toBeNull()
    await userEvent.click(screen.getByTestId('file-server-kind-linux'))
    await userEvent.click(screen.getByTestId('file-server-hand-on'))
    expect(written).toHaveBeenCalledOnce()
    written.mockRestore()
  })

  it('begins with the line on a Linux server', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64)')
    open(`#code=${CODE}`)
    expect(await screen.findByTestId('file-server-hand-on')).toBeVisible()
    expect(screen.getByTestId('file-server-kind-linux')).toHaveAttribute('aria-checked', 'true')
  })

  it('answers for the system that is chosen', async () => {
    open(`#code=${CODE}`)
    const facts = await openFacts()
    expect(within(facts).getByText(/LocalSystem/)).toBeVisible()
    await userEvent.click(screen.getByTestId('file-server-kind-linux'))
    expect(within(facts).getByText('/var/lib/file-server')).toBeVisible()
    expect(within(facts).queryByText(/LocalSystem/)).toBeNull()
    expect(screen.getByText(new RegExp(`sudo sh install.*--code ${CODE}`))).toBeVisible()
    await userEvent.click(screen.getByTestId('file-server-kind-nas'))
    expect(within(facts).getByText(/port 443 to .+, ghcr\.io, and \*\.githubusercontent\.com\./)).toBeVisible()
  })

  it.each([
    ['', 0, 'This link is incomplete.', 'Open it once more directly from the message.'],
    [`#code=${CODE}`, 1, 'This link no longer works.', 'If the server is connected already, there is nothing left to do.'],
  ])('says what to do about a link that does not hold: "%s"', async (fragment, asked, title, next) => {
    api.readInvitation.mockRejectedValue(new ApiRequestError('used up', 401))
    open(fragment)
    const refused = await screen.findByTestId('connect-by-link-refused')
    expect(within(refused).getByRole('heading', { level: 1 })).toHaveTextContent(title)
    expect(refused).toHaveTextContent(next)
    expect(refused).toHaveTextContent('ask the office for a new link')
    expect(api.readInvitation).toHaveBeenCalledTimes(asked)
    expect(screen.queryByTestId('connect-by-link-facts-open')).toBeNull()
    expect(screen.queryByTestId('connect-by-link-invited-by')).toBeNull()
  })

  it.each([
    [{ name: 'Anna Berger', email: 'anna@berger.example' }, 'Invited by anna@berger.example (Anna Berger). If that is not an address of the office, download nothing'],
    [{ name: 'Anna Berger, anna@berger.example', email: 'somebody@freemail.example' }, 'Invited by somebody@freemail.example. If that is not'],
    [{ name: null, email: 'anna@berger.example' }, 'Invited by anna@berger.example. If that is not an address of the office, download nothing'],
  ])('says right under the title who made the link', async (invitedBy, sentence) => {
    api.readInvitation.mockResolvedValue({ ...INVITATION, invitedBy })
    open(`#code=${CODE}`)
    const said = await screen.findByTestId('connect-by-link-invited-by')
    expect(said).toHaveTextContent(sentence)
    expect(said.previousElementSibling).toBe(screen.getByRole('heading', { level: 1 }))
  })

  it('says that the system warns where it does not know the publisher, and is silent where it does', async () => {
    const { installers } = INVITATION
    api.readInvitation.mockResolvedValue({ ...INVITATION, installers: installers.map((one) => ({ ...one, systemWarns: one.system === 'windows' })) })
    open(`#code=${CODE}`)
    expect(await screen.findByTestId('file-server-system-warns')).toHaveTextContent('Windows warns when you open it')
    await userEvent.click(screen.getByTestId('file-server-kind-macos'))
    expect(screen.getByTestId('file-server-download')).toBeInTheDocument()
    expect(screen.queryByTestId('file-server-system-warns')).toBeNull()
  })

  it('says for each system what to do there, and never speaks of a download where there is none', async () => {
    open(`#code=${CODE}`)
    const lead = await screen.findByTestId('connect-by-link-lead')
    expect(lead).toHaveTextContent('Download the program on the server that holds the plans.')
    await userEvent.click(screen.getByTestId('file-server-kind-linux'))
    expect(lead).toHaveTextContent('Enter this command on the server that holds the plans.')
    expect(lead).not.toHaveTextContent(/download/i)
    await userEvent.click(screen.getByTestId('file-server-kind-nas'))
    expect(lead).toHaveTextContent('Open this page where you manage the NAS.')
    expect(lead).not.toHaveTextContent(/asks you|download/i)
  })

  it('says until when the link is good', async () => {
    open(`#code=${CODE}`)
    expect(await screen.findByTestId('connect-by-link-valid')).toHaveTextContent(
      `The link works until ${formatDate(INVITATION.expiresAt, 'en')}.`
    )
  })

  it('answers what a careful administrator asks before running it', async () => {
    open(`#code=${CODE}`)
    const facts = within(await openFacts())
    expect(facts.getByText(/^Windows Server 2016 or later/)).toBeVisible()
    expect(facts.getByText(/downloads\.example\.com/)).toBeVisible()
    expect(facts.getByText(/file-server\.exe" log$/)).toBeVisible()
    expect(facts.getByText(/this cannot be switched off/)).toBeVisible()
    expect(facts.getByText(new RegExp(OPERATOR.replace(/[.()]/g, '\\$&')))).toBeVisible()
    for (const [name, href] of [['Imprint', '/legal/imprint'], ['Privacy', '/legal/privacy']] as const) {
      const link = facts.getByRole('link', { name })
      expect(link).toHaveAttribute('href', href)
      expect(link, 'this page’s address holds the code').toHaveAttribute('target', '_blank')
    }
  })

  it('has a Windows command that ends where the account for fewer rights goes', async () => {
    open(`#code=${CODE}`)
    expect(within(await openFacts()).getByText(/put “-Account OFFICE\\name” before the last bracket/)).toBeVisible()
    expect(screen.queryByText(/-Code 7K3QD/)).toBeNull()
    await userEvent.click(screen.getByTestId('file-server-by-line'))
    const command = screen.getByText(/-Code 7K3QD-M9XTB-4RWHZ-P2VCE/)
    expect(command.textContent).toMatch(/ -File .+ -Code [^ ]+ -Workspace [^ }]+ }$/)
  })

  it('keeps the code out of a recording of the page, whatever system is shown', async () => {
    open(`#code=${CODE}`)
    await screen.findByTestId('file-server-download')
    for (const kind of ['windows', 'macos', 'linux', 'nas']) {
      await userEvent.click(screen.getByTestId(`file-server-kind-${kind}`))
      const folded = screen.queryByTestId('file-server-by-line')
      if (folded?.dataset.state === 'closed') await userEvent.click(folded)
      const showing = [...document.querySelectorAll('main *')].filter((one) => [...one.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.includes(CODE)))
      expect(showing.length, kind).toBeGreaterThan(0)
      for (const one of showing) expect(one.closest('.ph-no-capture'), kind).not.toBeNull()
    }
  })

  it('does not call a link used up when nobody could check it', async () => {
    api.readInvitation.mockRejectedValueOnce(new ApiRequestError('busy', 503))
    open(`#code=${CODE}`)
    await userEvent.click(await screen.findByTestId('load-error-retry'))
    expect(await screen.findByTestId('file-server-download')).toBeVisible()
  })

  it('says so when a download led back here', async () => {
    open(`#code=${CODE}`, true)
    expect(await screen.findByTestId('connect-by-link-failed')).toHaveTextContent('could not be downloaded just now')
    expect(screen.getByText(/-Code 7K3QD/), 'the line it names is there').toBeVisible()
  })
})
