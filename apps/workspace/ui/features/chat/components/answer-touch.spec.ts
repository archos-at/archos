import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@/test-utils'
import { coarseFloorAxes } from '@/test-utils/touch-floor'
import { PlanChecklist, type PlanShape } from './PlanChecklist'

const plan: PlanShape = {
  title: 'Prüfplan Brandschutz',
  sections: ['Brandwand', 'Fluchtweg'],
  genre: 'checklist',
  depth: 'quick_check',
  basis: ['Bestandsplan'],
  excluded: [],
  documents: [],
}

describe('hand-written controls in answer content', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('the plan checklist removes a point and an Unterlage with a 44px control', () => {
    const onChange = vi.fn()
    render(createElement(PlanChecklist, { plan, onChange }))
    const sectionRemoval = within(screen.getAllByTestId('plan-point')[0]!).getByRole('button')
    const documentRemoval = within(screen.getByTestId('plan-basis')).getByRole('button')
    for (const control of [sectionRemoval, documentRemoval]) {
      expect(coarseFloorAxes(control.classList)).toEqual({ height: true, width: true })
    }

    fireEvent.click(sectionRemoval)
    expect(onChange).toHaveBeenLastCalledWith({ ...plan, sections: ['Fluchtweg'] })
    fireEvent.click(documentRemoval)
    expect(onChange).toHaveBeenLastCalledWith({ ...plan, basis: [] })
  })
})
