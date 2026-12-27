import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { findPassage } from '../../lib/passage-anchor'
import { PAGE_SCHEMA } from './page-schema'
import { pageContent, readPageSource } from './page-source'
import { placeOf, quoteAt, wordsOf } from './page-words'

let editor: Editor | null = null
const open = (markdown: string): Editor => {
  editor = new Editor({ element: document.createElement('div'), extensions: [...PAGE_SCHEMA], content: pageContent(readPageSource(markdown)) })
  return editor
}

afterEach(() => {
  editor?.destroy()
  editor = null
})

describe('the words of a page', () => {
  it('stand on a line of their own per block, without a mark of their source', () => {
    const page = open('# Titel\n\nEin **fetter** Satz.\n\n- eins\n- zwei')
    expect(wordsOf(page.state.doc).text).toBe('Titel\nEin fetter Satz.\neins\nzwei')
  })

  it('name the people and documents the text links to', () => {
    const page = open('Frag :person[Anna Berger]{user="user_anna"} zum [Protokoll](/app/library?doc=00000000-0000-4000-8000-000000000011).')
    expect(wordsOf(page.state.doc).text).toBe('Frag @Anna Berger zum Protokoll.')
  })

  it('lead back to where they stand', () => {
    const page = open('# Titel\n\nEin **fetter** Satz.')
    const words = wordsOf(page.state.doc)
    const span = findPassage(words.text, { exact: 'fetter Satz', prefix: '', suffix: '' })
    const place = span && placeOf(words, span)
    expect(place && page.state.doc.textBetween(place.from, place.to)).toBe('fetter Satz')
  })

  it('take a name whole though only part of it was quoted', () => {
    const page = open('Frag :person[Anna Berger]{user="user_anna"} zum Dach.')
    const words = wordsOf(page.state.doc)
    const span = findPassage(words.text, { exact: 'Berger zum', prefix: '', suffix: '' })
    const place = span && placeOf(words, span)
    expect(place && wordsOf(page.state.doc).stretches.find(({ isWhole }) => isWhole)?.from).toBe(place?.from)
  })

  it('are quoted with their neighbours and without the space around them', () => {
    const page = open('Die Raumhöhe beträgt 2,50 m im Erdgeschoss.')
    const start = 1 + 'Die Raumhöhe beträgt'.length
    expect(quoteAt(wordsOf(page.state.doc), { from: start, to: start + ' 2,50 m '.length })).toEqual({
      exact: '2,50 m',
      prefix: 'Die Raumhöhe beträgt ',
      suffix: ' im Erdgeschoss.',
    })
  })

  it('cannot be quoted from an empty selection', () => {
    const page = open('Satz.')
    expect(quoteAt(wordsOf(page.state.doc), { from: 2, to: 2 })).toBeNull()
  })
})
