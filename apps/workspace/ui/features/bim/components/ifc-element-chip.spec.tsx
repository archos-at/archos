import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { IfcElementChip } from './ifc-element-chip'
import { parseElementLink } from '../lib/element-question'

function chip(href: string, label = 'AW 38'): void {
  const link = parseElementLink(href)
  if (!link) throw new Error(`not a model link: ${href}`)
  render(<IfcElementChip link={link}>{label}</IfcElementChip>)
}

describe('IfcElementChip', () => {
  it('rewrites a link written against the old /model route', () => {
    chip('/app/projects/p1/model?element=abc')
    expect(screen.getByRole('link')).toHaveAttribute('href', '/app/projects/p1/files?element=abc')
  })

  it('describes a storey link as a storey link', () => {
    chip('/app/projects/p1/model?storey=Erdgeschoss', 'Erdgeschoss')
    expect(screen.getByRole('link')).toHaveAccessibleName(/Open storey Erdgeschoss in the model/)
  })
})
