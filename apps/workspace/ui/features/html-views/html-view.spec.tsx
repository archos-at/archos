import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { HtmlView } from './html-view'
import { HtmlViewDialog, nextHtmlViewZoom } from './html-view-dialog'

const frame = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }))
vi.mock('./html-view-frame', () => ({
  HtmlViewFrame: (props: {
    onStatus?: (s: string) => void
    onScriptError?: (m: string) => void
    onEscape?: () => void
    layout?: string
  }) => {
    frame.props = props
    return <div data-testid="html-view-frame" />
  },
}))
vi.mock('@/shared/components/CodeBlock', () => ({
  CodeBlock: ({ value }: { value: string }) => <pre data-testid="code">{value}</pre>,
}))

const status = (value: string) => {
  act(() => (frame.props?.onStatus as (s: string) => void)(value))
}

describe('HtmlView', () => {
  it('offers fullscreen only once the frame has spoken', async () => {
    const user = userEvent.setup()
    render(<HtmlView title="T" source={{ src: '/v' }} loadSource={async () => '<p>x</p>'} />)
    expect(screen.queryByTestId('html-view-fullscreen')).toBeNull()

    status('ready')
    await user.click(screen.getByTestId('html-view-fullscreen'))

    expect(screen.getByTestId('html-view-dialog')).toBeInTheDocument()
    expect(frame.props?.layout).toBe('fill')
  })

  it('replaces a silent frame by a failure notice', () => {
    render(<HtmlView title="T" source={{ src: '/v' }} />)
    status('failed')

    expect(screen.getByTestId('html-view-failed')).toBeInTheDocument()
    expect(screen.queryByTestId('html-view-frame')).toBeNull()
  })

  it('shows a script error of the view', () => {
    render(<HtmlView title="T" source={{ src: '/v' }} />)
    status('ready')
      act(() => (frame.props?.onScriptError as (m: string) => void)('boom'))

    expect(screen.getByTestId('html-view-error')).toHaveAttribute('title', 'boom')
  })
})

describe('HtmlViewDialog', () => {
  it('zooms in steps of a quarter between 50 and 200 percent', async () => {
    const user = userEvent.setup()
    render(<HtmlViewDialog open onClose={() => {}} title="T" source={{ src: '/v' }} />)
    const stage = () => screen.getByTestId('html-view-stage')

    await user.click(screen.getByTestId('html-view-zoom-in'))
    expect(stage()).toHaveAttribute('data-zoom', '125')
    await user.click(screen.getByTestId('html-view-zoom-reset'))
    expect(stage()).toHaveAttribute('data-zoom', '100')
    for (let i = 0; i < 4; i += 1) await user.click(screen.getByTestId('html-view-zoom-out'))
    expect(stage()).toHaveAttribute('data-zoom', '50')
    expect(screen.getByTestId('html-view-zoom-out')).toBeDisabled()
    expect(nextHtmlViewZoom(2, 1)).toBe(2)
    expect(nextHtmlViewZoom(0.5, -1)).toBe(0.5)
  })

  it('loads the source on demand and lists a download', async () => {
    const user = userEvent.setup()
    const loadSource = vi.fn().mockResolvedValue('<p>quelle</p>')
    render(
      <HtmlViewDialog
        open
        onClose={() => {}}
        title="T"
        source={{ src: '/v' }}
        loadSource={loadSource}
        download={{ href: '/d', name: 'a.html' }}
      />
    )
    expect(loadSource).not.toHaveBeenCalled()
    expect(screen.getByTestId('html-view-download')).toHaveAttribute('href', '/d')

    await user.click(screen.getByTestId('html-view-mode-source'))

    expect(await screen.findByTestId('code')).toHaveTextContent('<p>quelle</p>')
    expect(loadSource).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('html-view-frame')).toBeNull()
    await user.click(screen.getByTestId('html-view-mode-view'))
    expect(screen.getByTestId('html-view-frame')).toBeInTheDocument()
  })

  it('shows a notice when the source cannot be loaded', async () => {
    const user = userEvent.setup()
    render(
      <HtmlViewDialog
        open
        onClose={() => {}}
        title="T"
        source={{ src: '/v' }}
        loadSource={() => Promise.reject(new Error('x'))}
      />
    )
    await user.click(screen.getByTestId('html-view-mode-source'))
    expect(await screen.findByRole('status')).toBeInTheDocument()
    expect(screen.queryByTestId('code')).toBeNull()
  })

  it('has no mode switch without a source, and closes on the forwarded escape', () => {
    const onClose = vi.fn()
    render(<HtmlViewDialog open onClose={onClose} title="T" source={{ src: '/v' }} />)
    expect(screen.queryByTestId('html-view-mode-source')).toBeNull()
    ;(frame.props?.onEscape as () => void)()
    expect(onClose).toHaveBeenCalled()
  })
})
