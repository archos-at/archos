// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  FILES_ANCHOR,
  GENERAL_ANCHOR,
  README_ANCHOR,
  anchorOf,
  refusalsByAnchor,
} from './refusal-anchors'

const ANCHORS = [
  'name',
  'color.text',
  'color.series',
  'color.paper',
  'type.heading',
  'type.print',
  'page',
  'assets.logo',
  'templates.docx',
]

describe('anchorOf', () => {
  it('places a refusal at the slot its first word names', () => {
    expect(
      anchorOf('color.text #bbbbbb reaches 2.0:1 against paper #ffffff; text needs 4.5:1', ANCHORS)
    ).toBe('color.text')
    expect(anchorOf('type.heading.files.500 fonts/a.ttf is the face "A", not "B"', ANCHORS)).toBe(
      'type.heading'
    )
    expect(anchorOf('type.print.body.size is not a positive number of points', ANCHORS)).toBe(
      'type.print'
    )
    expect(anchorOf('assets.logo assets/logo.svg is not an SVG', ANCHORS)).toBe('assets.logo')
    expect(anchorOf('page.margin.top is not a positive number of millimetres', ANCHORS)).toBe(
      'page'
    )
    expect(anchorOf('name is empty', ANCHORS)).toBe('name')
  })

  it('takes the longest anchor, so the series never lands on another colour', () => {
    expect(anchorOf('color.series holds 1 to 6 colours', [...ANCHORS, 'color'])).toBe(
      'color.series'
    )
  })

  it('sends the rules, loose files and anything unknown to their own places', () => {
    expect(anchorOf('README.md is empty: it holds the rules', ANCHORS)).toBe(README_ANCHOR)
    expect(
      anchorOf('fonts/x.ttf is a font no type slot names, so it carries no licence entry', ANCHORS)
    ).toBe(FILES_ANCHOR)
    expect(
      anchorOf('the design system holds more than 25165824 bytes; remove a file', ANCHORS)
    ).toBe(GENERAL_ANCHOR)
    expect(anchorOf('colour.textish is odd', ANCHORS)).toBe(GENERAL_ANCHOR)
  })

  it('groups every refusal under its anchor in order', () => {
    const placed = refusalsByAnchor(['color.text a', 'name is empty', 'color.text b'], ANCHORS)
    expect(placed.get('color.text')).toEqual(['color.text a', 'color.text b'])
    expect(placed.get('name')).toEqual(['name is empty'])
  })
})
