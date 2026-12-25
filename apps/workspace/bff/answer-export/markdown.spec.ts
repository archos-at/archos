/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { answerExportCopy } from '@/i18n/namespaces/answer-export'
import * as markdown from './markdown'
import type { DocBlock } from './blocks'

const german = translatorFor(answerExportCopy, 'de')
const english = translatorFor(answerExportCopy, 'en')
const markdownToBlocks = (text: string, t = german) => markdown.markdownToBlocks(text, t)

const runsText = (block: DocBlock): string =>
  block.kind === 'paragraph' ? block.runs.map((r) => r.text).join('') : ''

describe('markdownToBlocks — diagram fences', () => {
  it('labels a mermaid fence and keeps its source', () => {
    const blocks = markdownToBlocks('```mermaid\ngraph TD; A-->B\n```')

    expect(blocks).toHaveLength(2)
    expect(runsText(blocks[0])).toContain('Diagramm')
    expect(runsText(blocks[0])).toContain('mermaid')
    expect(runsText(blocks[1])).toBe('graph TD; A-->B')

    expect(blocks[1].kind === 'paragraph' && blocks[1].runs[0].mono).toBe(true)
    expect(blocks[0].kind === 'paragraph' && blocks[0].runs[0].mono).toBeFalsy()
  })

  it('labels a drawing in the language of the document', () => {
    const [diagram] = markdownToBlocks('```mermaid\ngraph TD; A-->B\n```', english)
    const [sketch] = markdownToBlocks('```excalidraw\n{}\n```', english)

    expect(runsText(diagram)).toBe('Diagram (mermaid) — here as source text, in the original as a drawing.')
    expect(runsText(sketch)).toMatch(/^Sketch — not reproduced in this file\./)
  })

  it('is not fooled by case or padding in the fence info string', () => {
    const blocks = markdownToBlocks('```  MERMAID  \ngraph TD; A-->B\n```')
    expect(blocks).toHaveLength(2)
    expect(runsText(blocks[0])).toContain('Diagramm')
  })

  it('treats a bare fence as code, not as a drawing', () => {
    const blocks = markdownToBlocks('```\nplain\n```')
    expect(blocks).toHaveLength(1)
  })
})

describe('markdownToBlocks — the answer dialect', () => {
  it('prints a check as its table, a details block open, and an energy class as its letter', () => {
    const blocks = markdownToBlocks(
      [
        ':::check',
        '| Anforderung | Ist | Soll |',
        '|---|---|---|',
        '| Trittschall | 57 dB | ≥ 55 dB |',
        ':::',
        '',
        ':::details[Herleitung]',
        'Klasse :energy-class[B] laut Energieausweis.',
        ':::',
      ].join('\n')
    )
    expect(blocks[0]).toMatchObject({ kind: 'table', head: ['Anforderung', 'Ist', 'Soll'] })
    const text = blocks.map((block) => (block.kind === 'paragraph' ? block.runs.map((run) => run.text).join('') : '')).join('\n')
    expect(text).toContain('Herleitung')
    expect(text).toContain('Klasse B laut Energieausweis.')
    expect(text).not.toContain(':::')
  })
})
