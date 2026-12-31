import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SidePanelPresence } from '@/components/motion/side-panel-presence'
import { standingCovers } from './stage-fit'

const played: Animation[] = []

beforeEach(() => {
  played.length = 0
  Element.prototype.animate = () => {
    const animation = { playState: 'running', cancel: () => undefined, onfinish: null } as unknown as Animation
    played.push(animation)
    return animation
  }
})

afterEach(() => {
  delete (Element.prototype as { animate?: unknown }).animate
})

const Panel = ({ open }: { open: boolean }) => (
  <SidePanelPresence open={open} side={false}>
    <section data-testid="panel" data-stage-cover="" />
  </SidePanelPresence>
)

describe('SidePanelPresence', () => {
  it('keeps a closed panel, out of reach and no longer covering the sheet, until it has faded', async () => {
    const view = render(<Panel open />)
    expect(standingCovers(view.container)).toHaveLength(1)

    view.rerender(<Panel open={false} />)

    expect(screen.getByTestId('side-panel-frame')).toHaveAttribute('data-leaving')
    expect(screen.getByTestId('side-panel-frame')).toHaveAttribute('inert')
    expect(standingCovers(view.container)).toHaveLength(0)

    act(() => void played.at(-1)?.onfinish?.call(played.at(-1)!, {} as AnimationPlaybackEvent))

    await waitFor(() => expect(screen.queryByTestId('panel')).toBeNull())
  })

  it('covers the sheet again when it is reopened while fading', () => {
    const view = render(<Panel open />)

    view.rerender(<Panel open={false} />)
    view.rerender(<Panel open />)

    expect(screen.getByTestId('side-panel-frame')).not.toHaveAttribute('data-leaving')
    expect(standingCovers(view.container)).toHaveLength(1)
  })
})
