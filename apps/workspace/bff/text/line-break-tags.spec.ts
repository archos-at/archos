import { describe, expect, it } from 'vitest'
import { pageTree } from './page-tree'

const typesIn = (markdown: string): string[] => {
  const cell = pageTree(markdown).tree.children[0]
  const words = cell?.type === 'table' ? cell.children[1]?.children[0] : cell
  return words && 'children' in words ? words.children.map(({ type }) => type) : [words?.type ?? '']
}

describe('a line break written as a tag', () => {
  it.each(['<br>', '<br/>', '<BR />'])('is a break in a cell and in a line: %s', (tag) => {
    expect(typesIn(`| Raum |\n| - |\n| Aula${tag}Nord |`)).toEqual(['text', 'break', 'text'])
    expect(typesIn(`Aula${tag}Nord`)).toEqual(['text', 'break', 'text'])
  })

  it('keeps its place in the source and leaves everything else alone', () => {
    const { source, tree } = pageTree('Aula<br>Nord <b>Süd</b> `<br>` \\<br>')
    const line = tree.children[0]
    const found = line?.type === 'paragraph' ? line.children : []
    expect(source.slice(found[1]?.position?.start.offset, found[1]?.position?.end.offset)).toBe('<br>')
    expect(found.map(({ type }) => type)).toEqual(['text', 'break', 'text', 'html', 'text', 'html', 'text', 'inlineCode', 'text'])
    expect(typesIn('<br>')).toEqual(['html'])
  })
})
