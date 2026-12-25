// @disk-inputs: shared/brand/fonts/Switzer-Semibold.woff2
/**
 * @vitest-environment node
 */

import React from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import { describe, expect, it } from 'vitest'
import { BlocksDocument, blockNodes, type PdfBlock } from './blocks-to-pdf'

const EVERY_BLOCK: PdfBlock[] = [
  { kind: 'heading', level: 2, text: 'Beurteilung' },
  { kind: 'heading', level: 3, text: 'Gebäudeklasse 4' },
  {
    kind: 'paragraph',
    runs: [
      { text: 'Höchstens ', bold: true },
      { text: '40 m bis zum Ausgang, siehe https://www.ris.bka.gv.at/ oib-2.pdf.' },
    ],
  },
  { kind: 'paragraph', runs: [{ text: 'OIB-Richtlinie 2, Ausgabe 2023' }], style: 'meta' },
  { kind: 'bullets', items: [[{ text: 'Erster Punkt' }], [{ text: 'Zweiter Punkt' }]], levels: [0, 1] },
  { kind: 'rule' },
]

const COVER = {
  title: 'Fluchtwege und Ausgänge — OIB-Richtlinie 2',
  facts: [
    { label: 'Project', value: 'Wohnhaus Seestadt, Bauteil C' },
    { label: 'Created on', value: '19 August 2026' },
  ],
}

const textsIn = (node: React.ReactNode, found: string[] = []): string[] => {
  if (typeof node === 'string') found.push(node)
  else if (typeof node === 'number') found.push(String(node))
  else if (Array.isArray(node)) node.forEach((child) => textsIn(child, found))
  else if (React.isValidElement(node)) {
    textsIn((node.props as { children?: React.ReactNode }).children, found)
  }
  return found
}

const elementsIn = (node: React.ReactNode, found: React.ReactElement[] = []): React.ReactElement[] => {
  if (Array.isArray(node)) node.forEach((child) => elementsIn(child, found))
  else if (React.isValidElement(node)) {
    found.push(node)
    elementsIn((node.props as { children?: React.ReactNode }).children, found)
  }
  return found
}

describe('rendering a document', () => {
  it('produces a PDF for every kind of block it takes', async () => {
    const buffer = await renderToBuffer(<BlocksDocument cover={COVER} blocks={EVERY_BLOCK} />)

    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(buffer.length).toBeGreaterThan(1000)
  })

  it('lays out a document long enough to paginate', async () => {
    const long: PdfBlock[] = Array.from({ length: 90 }, (_, index) => ({
      kind: 'paragraph',
      runs: [{ text: `Absatz ${index}: ${'Fluchtweg '.repeat(24)}` }],
    }))

    const buffer = await renderToBuffer(<BlocksDocument cover={COVER} blocks={long} />)

    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  })

  it('renders an empty body rather than refusing one', async () => {
    const buffer = await renderToBuffer(<BlocksDocument cover={COVER} blocks={[]} />)

    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  })
})

describe('the shapes the renderer reads off a block', () => {
  it('keeps a bracketed number in running prose as prose', () => {
    const nodes = blockNodes([
      { kind: 'paragraph', runs: [{ text: 'Siehe [3] und [4].' }] },
    ])

    expect(textsIn(nodes)).toContain('Siehe [3] und [4].')
  })

  it('makes an address in run text a real link', () => {
    const nodes = blockNodes([
      { kind: 'paragraph', runs: [{ text: 'Quelle: https://www.oib.or.at/rl2.pdf.' }] },
    ])

    const links = elementsIn(nodes).filter(
      (element) => (element.props as { src?: string }).src !== undefined
    )
    expect(links).toHaveLength(1)
    expect((links[0].props as { src: string }).src).toBe('https://www.oib.or.at/rl2.pdf')
  })

  it('unwraps a markdown link left in a written sources entry', () => {
    const nodes = blockNodes([
      { kind: 'paragraph', runs: [{ text: '[OIB-RL 2](https://www.oib.or.at/rl2.pdf), S. 18' }] },
    ])

    const links = elementsIn(nodes).filter(
      (element) => (element.props as { src?: string }).src !== undefined
    )
    expect(links).toHaveLength(1)
    expect((links[0].props as { src: string }).src).toBe('https://www.oib.or.at/rl2.pdf')
    expect(textsIn(nodes)).toContain('OIB-RL 2')
    expect(textsIn(nodes)).toContain(', S. 18')
  })

  it('renders one node per block, for every kind', () => {
    expect(blockNodes(EVERY_BLOCK)).toHaveLength(EVERY_BLOCK.length)
    expect(blockNodes(EVERY_BLOCK).every((node) => node !== undefined)).toBe(true)
  })
})
