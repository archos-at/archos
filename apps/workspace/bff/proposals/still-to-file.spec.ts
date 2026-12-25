// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { filingSuggestionTarget, stillToFile } from './still-to-file'

const paths = new Map([
  ['f-protocols', '05 Protokolle'],
  ['f-plans', '02 Pläne'],
])
const pathOf = (id: string): string | undefined => paths.get(id)
const at = (id: string, folderId: string | null) => ({ id, name: `${id}.pdf`, folderId })

describe('a filing suggestion and where its files lie', () => {
  it('leaves out a file that already lies in the suggested folder, however the path is spelled', () => {
    const files = [at('there', 'f-protocols'), at('elsewhere', 'f-plans'), at('root', null), at('unknown', 'f-gone')]
    expect(stillToFile(files, ' 05 protokolle/', pathOf).map((file) => file.id)).toEqual(['elsewhere', 'root', 'unknown'])
  })

  it('is a move the filing review proposed, never one asked for in a chat', () => {
    const move = (basis?: 'name') =>
      ({ kind: 'file_operation', payload: { operation: 'move', basis, operations: [{ document: 'a.pdf', target_folder: '05 Protokolle' }] } }) as Parameters<typeof filingSuggestionTarget>[0]
    expect(filingSuggestionTarget(move('name'), null)).toBe('05 Protokolle')
    expect(filingSuggestionTarget(move('name'), 'conversation-1')).toBeNull()
    expect(filingSuggestionTarget(move(), null)).toBeNull()
  })
})
