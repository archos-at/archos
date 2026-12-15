import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { notifyCameraFrame } from '../lib/camera-frame'
import { ViewCube } from './view-cube'

describe('ViewCube', () => {
  it('turns with the camera and turns the camera to the face clicked', async () => {
    const user = userEvent.setup()
    const canvas = document.createElement('canvas')
    const onView = vi.fn()
    render(<ViewCube canvasRef={{ current: canvas }} onView={onView} />)
    const cube = screen.getByTestId('model-view-cube')
    expect(cube.style.visibility).toBe('hidden')

    act(() =>
      notifyCameraFrame(canvas, {
        position: { x: 5, y: 5, z: 5 },
        target: { x: 0, y: 0, z: 0 },
        up: { x: 0, y: 1, z: 0 },
        pixelsPerMetre: null,
      })
    )
    expect(cube.style.visibility).toBe('visible')
    const shown = Array.from(cube.querySelectorAll<HTMLElement>('[data-face]'))
      .filter((face) => face.style.visibility === 'visible')
      .map((face) => face.textContent)
    expect(shown).toEqual(['Top', 'S', 'E'])

    await user.click(cube.querySelector<HTMLElement>('[data-face="south"]')!)
    expect(onView).toHaveBeenCalledWith('south')
  })
})
