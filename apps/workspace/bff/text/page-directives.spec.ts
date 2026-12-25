/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import * as editor from '@/features/documents/pages/lib/page-elements'
import { answerPoint } from '@/lib/annotations/answer-point'
import { translatorFor } from '@/i18n/namespace'
import { answerExportCopy } from '@/i18n/namespaces/answer-export'
import { markdownToBlocks } from '@/lib/answer-export/markdown'

import { stripDirectives } from './answer-directives'
import * as text from './page-directives'

const HREF = '/app/office-shelf?folder=a&doc=6d0c1c7e-4a55-4f3e-9d3f-0a1b2c3d4e5f'

describe('the names of the page elements', () => {
  it('are the ones the page editor writes', () => {
    expect([
      text.CALLOUT_DIRECTIVE,
      text.CALLOUT_TONES,
      text.TOGGLE_DIRECTIVE,
      text.COLUMNS_DIRECTIVE,
      text.COLUMN_DIRECTIVE,
      text.MAX_COLUMNS,
      text.PAGE_CARD_DIRECTIVE,
      text.FILE_CARD_DIRECTIVE,
      text.CONTENTS_DIRECTIVE,
      text.OPEN_POINTS_DIRECTIVE,
      text.PERSON_DIRECTIVE,
    ]).toEqual([
      editor.CALLOUT,
      editor.CALLOUT_TONES,
      editor.TOGGLE,
      editor.COLUMNS,
      editor.COLUMN,
      editor.MAX_COLUMNS,
      editor.PAGE_CARD,
      editor.FILE_CARD,
      editor.CONTENTS,
      editor.OPEN_POINTS,
      editor.PERSON,
    ])
  })
})

describe('stripDirectives: a page as plain Markdown', () => {
  it.each([
    ['a callout', ':::callout{tone="warning"}\nFrist **beachten**.\n:::', 'Frist **beachten**.'],
    ['columns', '::::columns\n:::column\nlinks\n:::\n\n:::column\nrechts\n:::\n::::', 'links\n\nrechts'],
    ['a callout in a column', '::::columns\n:::column\n:::callout{tone="tip"}\na\n:::\n:::\n:::column\nb\n:::\n::::', 'a\n\nb'],
    ['a callout in a list', '- a\n\n  :::callout{tone="tip"}\n  b\n  :::\n- c', '- a\n\n  b\n\n- c'],
    ['a callout in a quote', '> a\n> :::callout{tone="tip"}\n> b\n> :::\n> c', '> a\n>\n> b\n>\n> c'],
  ])('drops the lines around %s and keeps what it holds', (_, markdown, plain) => {
    expect(stripDirectives(markdown)).toBe(plain)
  })

  it('never runs the words of a dropped line’s neighbours together', () => {
    expect(stripDirectives('Davor\n:::callout{tone="note"}\nInnen\n:::\nDanach')).toBe('Davor\n\nInnen\n\nDanach')
    expect(stripDirectives(`Davor\n::page[Plan]{href="${HREF}"}\nDanach`)).toBe(`Davor\n\n[Plan](${HREF})\n\nDanach`)
  })

  it('keeps the tables and the code a callout holds', () => {
    const held = '| a | b |\n|---|---|\n| 1 | 2 |\n\n```\n:::callout\n::contents\n:::\n```'
    expect(stripDirectives(`:::callout{tone="note"}\n${held}\n:::`)).toBe(held)
  })

  it.each(['page', 'file'])('turns ::%s into a link', (name) => {
    expect(stripDirectives(`::${name}[Plan \\[EG\\] a:b]{href="${HREF}"}`)).toBe(`[Plan \\[EG\\] a:b](${HREF})`)
    expect(stripDirectives(`::${name}[Plan [EG]]{href=/app/a}`)).toBe('[Plan [EG]](/app/a)')
    expect(stripDirectives(`::${name}{href='${HREF}'}`)).toBe(`[${HREF}](${HREF})`)
    expect(stripDirectives(`> ::${name}[Plan]{href="/app/a (1)?doc=x"}`)).toBe('> [Plan](/app/a%20%281%29?doc=x)')
    expect(stripDirectives(`- ::${name}[Plan]{href="${HREF}"}\n- b`)).toBe(`- [Plan](${HREF})\n- b`)
  })

  it('drops a table of contents, and open points without a label', () => {
    expect(stripDirectives('::contents\n\n# A')).toBe('# A')
    expect(stripDirectives('Davor\n\n::contents\n\n::open-points{project="p1"}\n\nDanach')).toBe('Davor\n\nDanach')
    expect(stripDirectives('::open-points[Haus A]{project="p1"}')).toBe('Haus A')
  })

  it('names a person, wherever they stand', () => {
    expect(stripDirectives('Mit :person[Anna Huber]{user="user_01"}:person[Jo \\[extern\\]]{user=user_02}, 10:30.')).toBe(
      'Mit @Anna Huber@Jo \\[extern\\], 10:30.'
    )
    expect(stripDirectives('| :person[Anna]{user="u"} | x |')).toBe('| @Anna | x |')
    expect(stripDirectives(':::details[Fragen an :person[Anna]{user="u"} zu [Plan](/app/a)]\nx\n:::')).toBe('**Fragen an @Anna zu [Plan](/app/a)**\n\nx')
  })

  it.each([
    'Um 10:30 Uhr, Hinweis:Achtung und :person ohne Klammer.',
    'Rolle :person[Anna]{role="u"} ohne Kennung.',
    ':person[Anna] ohne Kennung, \\:person[Anna]{user="u"} mit Schrägstrich, :unbekannt[x]{user="u"}.',
    '::page[Ohne Ziel]',
    '::page',
    '::page[Plan]{href=/app/a?doc=b}',
    '::contents[Übersicht]',
    '::open-points',
    `::seite[Plan]{href="${HREF}"}`,
    `Siehe ::page[Plan]{href="${HREF}"} im Satz.`,
    '`:person[Anna]{user="u"}` ist Code.',
    `\`\`\`\n::page[Plan]{href="${HREF}"}\n:person[Anna]{user="u"}\n\`\`\``,
    '> ```\n> :::callout\n> :person[Anna]{user="u"}\n> ```\n> :::',
  ])('leaves what is no page element as written: %s', (markdown) => {
    expect(stripDirectives(markdown)).toBe(markdown)
  })
})

describe('what is made of the plain Markdown', () => {
  const page = `:::callout{tone="warning"}\nMit :person[Anna]{user="u"} klären.\n:::\n\n::page[Wandaufbau]{href="${HREF}"}`

  it('quotes an answer in words alone', () => {
    expect(answerPoint(page, null, new Set())).toBe('Mit @Anna klären.')
    expect(answerPoint(`::page[Wandaufbau]{href="${HREF}"}`, null, new Set())).toBe('Wandaufbau')
  })

  it('prints a file with the title and the address of a card', () => {
    expect(markdownToBlocks(page, translatorFor(answerExportCopy, 'de'))).toEqual([
      { kind: 'paragraph', runs: [{ text: 'Mit @Anna klären.' }] },
      { kind: 'paragraph', runs: [{ text: `Wandaufbau (${HREF})` }] },
    ])
  })
})

describe('attributeIn', () => {
  it.each([
    ['href="a b" user=\'u\' project=p1', 'project', 'p1'],
    ['href="a b" user=\'u\' project=p1', 'user', 'u'],
    ['SRC="bild.png" alt=""', 'src', 'bild.png'],
    ['title="see href=x" href="y"', 'href', 'y'],
    ['data-href="x"', 'href', ''],
    ['', 'href', ''],
  ])('reads %j for %s', (attributes, name, expected) => {
    expect(text.attributeIn(attributes, name)).toBe(expected)
  })

  it.each(['a', ' a=', ' a="', " a='b", ' a=b"', '"'])('reads half a million characters without going back over them: %j', (piece) => {
    expect(text.attributeIn(piece.repeat(500_000 / piece.length), 'href')).toBe('')
  })
})
