import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

it('answers null until the renderer has loaded, then draws again with it', async () => {
  const { useRenderer } = await vi.importActual<typeof import('./renderer')>('./renderer')
  const seen: unknown[] = []
  function Probe() {
    const renderer = useRenderer()
    seen.push(renderer)
    return renderer && renderer !== 'failed' ? <p>{typeof renderer.buildSurface}</p> : null
  }
  render(<Probe />)

  expect(await screen.findByText('function')).toBeInTheDocument()
  expect(seen[0]).toBeNull()
})
