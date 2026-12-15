import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ArmedWait, FileTool, FileViewState } from '../../lib/file-view-machine'
import { ArmedStatus, HintChip, TouchHint, chipPlace } from './plan-hint'
import { PlanTools } from './plan-tools'

const WAITS: ReadonlyArray<[ArmedWait, string, string]> = [
  ['point', 'Click the place', 'Tap the place'],
  ['measure', 'Click the first point', 'Tap the first point'],
  ['chain', 'Keep clicking · ↵ ends', 'Keep tapping · "Done" ends'],
  ['sheet', 'Click the first point · in mm', 'Tap the first point · in mm'],
  ['room', 'Click inside a room', 'Tap inside a room'],
  ['ask', 'Drag a frame', 'Drag a frame'],
  ['setScale', 'Set the scale first', 'Set the scale first'],
  ['noScale', 'No scale found', 'No scale found'],
]

const onStage = (waiting: ArmedWait | null) => (
  <div data-testid="stage">
    <span data-testid="paper" />
    <button type="button">Zoom in</button>
    <HintChip waiting={waiting} />
  </div>
)

describe('the hint by the cursor', () => {
  it.each(WAITS)('shows the short form for %s while a mouse is over the stage, with Esc beside it', (wait, pointer) => {
    render(onStage(wait))
    const chip = screen.getByTestId('plan-tool-chip')
    expect(chip).not.toBeVisible()
    fireEvent.pointerMove(screen.getByTestId('paper'), { clientX: 300, clientY: 200, pointerType: 'mouse' })
    expect(chip).toBeVisible()
    expect(chip).toHaveTextContent(`${pointer}Esc`)
    expect(chip).toHaveAttribute('data-tool', wait)
    expect(chip.parentElement).toHaveAttribute('aria-hidden', 'true')
  })

  it('leaves with the cursor, rests while it is on a control, and never shows for a pen or a finger', () => {
    render(onStage('point'))
    const chip = screen.getByTestId('plan-tool-chip')
    fireEvent.pointerMove(screen.getByTestId('paper'), { clientX: 300, clientY: 200, pointerType: 'mouse' })
    expect(chip).toBeVisible()
    fireEvent.pointerMove(screen.getByRole('button', { name: 'Zoom in' }), { clientX: 300, clientY: 200, pointerType: 'mouse' })
    expect(chip).not.toBeVisible()
    fireEvent.pointerMove(screen.getByTestId('paper'), { clientX: 300, clientY: 200, pointerType: 'mouse' })
    fireEvent.pointerLeave(screen.getByTestId('stage'))
    expect(chip).not.toBeVisible()
    fireEvent.pointerMove(screen.getByTestId('paper'), { clientX: 300, clientY: 200, pointerType: 'touch' })
    expect(chip).not.toBeVisible()
  })

  it('steps aside while a right-click menu is open, and comes back once it is closed', () => {
    const { rerender } = render(onStage('chain'))
    const chip = screen.getByTestId('plan-tool-chip')
    const paper = screen.getByTestId('paper')
    fireEvent.pointerMove(paper, { clientX: 300, clientY: 200, pointerType: 'mouse' })
    fireEvent.contextMenu(paper, { clientX: 300, clientY: 200 })
    expect(chip).not.toBeVisible()
    rerender(
      <>
        {onStage('chain')}
        <div role="menu" data-state="open" />
      </>
    )
    fireEvent.pointerMove(paper, { clientX: 320, clientY: 210, pointerType: 'mouse' })
    expect(chip).not.toBeVisible()
    rerender(onStage('chain'))
    fireEvent.pointerMove(paper, { clientX: 320, clientY: 210, pointerType: 'mouse' })
    expect(chip).toBeVisible()
  })

  it('follows the cursor in a file opened in a dialog, where only the stage’s own controls hold it back', () => {
    render(<div role="dialog">{onStage('point')}</div>)
    const chip = screen.getByTestId('plan-tool-chip')
    fireEvent.pointerMove(screen.getByTestId('paper'), { clientX: 300, clientY: 200, pointerType: 'mouse' })
    expect(chip).toBeVisible()
    fireEvent.pointerMove(screen.getByRole('button', { name: 'Zoom in' }), { clientX: 300, clientY: 200, pointerType: 'mouse' })
    expect(chip).not.toBeVisible()
  })

  it('does not come back where the cursor left it when a tool is taken up again by its key after the cursor went', () => {
    const { rerender } = render(onStage('point'))
    const chip = screen.getByTestId('plan-tool-chip')
    fireEvent.pointerMove(screen.getByTestId('paper'), { clientX: 300, clientY: 200, pointerType: 'mouse' })
    expect(chip).toBeVisible()
    rerender(onStage(null))
    fireEvent.pointerLeave(screen.getByTestId('stage'))
    rerender(onStage('point'))
    expect(chip).not.toBeVisible()
  })

  it('shows nothing while nothing waits', () => {
    render(onStage(null))
    fireEvent.pointerMove(screen.getByTestId('paper'), { clientX: 300, clientY: 200, pointerType: 'mouse' })
    expect(screen.getByTestId('plan-tool-chip')).not.toBeVisible()
  })

  it('sits below-left of the cursor, away from the snap tag and the running length on its right', () => {
    const chip = { width: 140, height: 24 }
    const stage = { width: 1000, height: 700 }
    expect(chipPlace({ x: 400, y: 300 }, chip, stage, 'chain')).toEqual({ left: 248, top: 316 })
    expect(chipPlace({ x: 400, y: 300 }, chip, stage, 'point')).toEqual({ left: 248, top: 316 })
  })

  it('flips right at the stage’s left edge, under the snap tag while measuring, and above the cursor at its foot', () => {
    const chip = { width: 140, height: 24 }
    const stage = { width: 1000, height: 700 }
    expect(chipPlace({ x: 60, y: 300 }, chip, stage, 'point')).toEqual({ left: 72, top: 316 })
    expect(chipPlace({ x: 60, y: 300 }, chip, stage, 'chain')).toEqual({ left: 72, top: 348 })
    expect(chipPlace({ x: 400, y: 680 }, chip, stage, 'point')).toEqual({ left: 248, top: 640 })
  })
})

describe('the hint on touch and for a screen reader', () => {
  it.each(WAITS)('on touch, says %s in its short touch line', (wait, _, touch) => {
    render(<TouchHint waiting={wait} />)
    expect(screen.getByTestId('plan-tool-note')).toHaveTextContent(touch)
  })

  it('keeps the whole sentence for a screen reader, in one node', () => {
    const { rerender } = render(<ArmedStatus waiting="point" touch={false} />)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Click the place.')
    rerender(<ArmedStatus waiting="chain" touch={false} />)
    expect(screen.getByRole('status')).toBe(status)
    expect(status).toHaveTextContent(/^Keep clicking\. A double click or Enter ends the length/)
    rerender(<ArmedStatus waiting={null} touch={false} />)
    expect(status).toBeEmptyDOMElement()
  })
})

describe('the rail', () => {
  const offered = new Set<FileTool>(['measure', 'point', 'ask'])
  const state = (tool: FileViewState['tool']): FileViewState => ({ tool, wait: null, layers: tool ? ['tool'] : [] })
  const pressed = () => ['plan-tool-measure', 'inline-annotate', 'plan-tool-ask'].filter((id) => screen.getByTestId(id).getAttribute('aria-pressed') === 'true')

  it.each<[FileViewState['tool'], string[], string[]]>([
    [null, [], []],
    ['measure', ['plan-tool-measure'], ['measure-help']],
    ['room', ['plan-tool-measure'], ['measure-help']],
    ['point', ['inline-annotate'], ['annotate-help']],
    ['ask', ['plan-tool-ask'], []],
  ])('with %s in hand presses %j and shows %j beside it', (tool, words, helps) => {
    render(
      <PlanTools
        offered={offered}
        view={state(tool)}
        onArm={vi.fn()}
        help={{ measure: <button type="button" data-testid="measure-help" />, point: <button type="button" data-testid="annotate-help" /> }}
      />
    )
    const rail = screen.getByTestId('plan-tools')
    expect(rail).toHaveAttribute('data-orientation', 'vertical')
    expect(Array.from(rail.querySelectorAll('button[data-testid]'), (tool) => tool.getAttribute('aria-label'))).toEqual(expect.arrayContaining(['Measure', 'Annotation', 'Ask']))
    expect(pressed()).toEqual(words)
    expect(['measure-help', 'annotate-help'].filter((id) => screen.queryByTestId(id))).toEqual(helps)
  })

  it('arms the word pressed, and tells a refused one’s reason instead', () => {
    const onArm = vi.fn()
    render(<PlanTools offered={offered} view={state(null)} onArm={onArm} refused={{ ask: 'Asking works on the current revision' }} />)
    fireEvent.click(screen.getByTestId('plan-tool-measure'))
    expect(onArm).toHaveBeenCalledWith('measure')
    fireEvent.click(screen.getByTestId('plan-tool-ask'))
    expect(onArm).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('plan-tool-ask')).toHaveAttribute('aria-disabled', 'true')
  })
})
