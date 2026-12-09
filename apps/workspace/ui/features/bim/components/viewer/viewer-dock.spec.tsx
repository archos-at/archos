import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Home } from 'lucide-react'
import { ViewerDock } from './viewer-dock'
import { ViewerIconButton } from './viewer-icon-button'

describe('ViewerDock', () => {
  it('keeps the way out inside the tool pill, behind a divider', () => {
    const { container } = render(
      <ViewerDock
        lead={<ViewerIconButton label="Ganzes Modell" icon={Home} />}
        trail={<ViewerIconButton label="Mehr" icon={Home} />}
      >
        <ViewerIconButton label="Ebenen" icon={Home} />
      </ViewerDock>
    )
    expect(container.querySelectorAll('[data-slot="viewer-surface"]')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Mehr' })).toBeInTheDocument()
  })
})
