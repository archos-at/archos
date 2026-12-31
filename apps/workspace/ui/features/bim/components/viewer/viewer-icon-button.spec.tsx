import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Video } from 'lucide-react'

import { ViewerIconButtonBase } from './viewer-icon-button'

describe('ViewerIconButtonBase', () => {
  it('grows to its word on touch too, where a square button would let it spill', () => {
    render(<ViewerIconButtonBase label="Ansicht" icon={Video} adornment={<span>Draufsicht</span>} />)
    expect(screen.getByRole('button')).toHaveClass('pointer-coarse:w-auto')
  })

  it('stays square without a word', () => {
    render(<ViewerIconButtonBase label="Ansicht" icon={Video} />)
    expect(screen.getByRole('button')).toHaveClass('pointer-coarse:size-11')
    expect(screen.getByRole('button')).not.toHaveClass('pointer-coarse:w-auto')
  })
})
