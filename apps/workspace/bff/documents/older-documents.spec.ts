// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { replacedInTheirFolder } from './older-documents'

const OLD = '00000000-0000-4000-8000-00000000000a'
const NEW = '00000000-0000-4000-8000-00000000000b'
const at = (id: string, filename: string, folderId: string | null) => ({ id, filename, folderId, collectionName: 'c' })

describe('versions the file list hides', () => {
  it('is an older one whose replacement lies in the same folder, named by id or by file name', () => {
    const together = [at(OLD, 'EP-03_A.pdf', 'plans'), at(NEW, 'EP-03_B.pdf', 'plans')]
    expect(replacedInTheirFolder([{ older: OLD, newer: NEW }], together)).toEqual([OLD])
    expect(replacedInTheirFolder([{ older: 'EP-03_A.pdf', newer: 'EP-03_B.pdf' }], together)).toEqual([OLD])
  })

  it('counts an older one whose replacement lies elsewhere, is gone or may not be seen', () => {
    const replacement = [{ older: OLD, newer: NEW }]
    expect(replacedInTheirFolder(replacement, [at(OLD, 'a.pdf', 'plans'), at(NEW, 'b.pdf', null)])).toEqual([])
    expect(replacedInTheirFolder(replacement, [at(OLD, 'a.pdf', 'plans')])).toEqual([])
  })
})
