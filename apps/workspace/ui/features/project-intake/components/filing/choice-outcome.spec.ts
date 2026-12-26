// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { choiceOutcome } from './choice-outcome'
import { buildChosenTree } from './folder-tree'

function pathed(path: string, size = 10): File {
  const file = new File(['x'.repeat(size)], path.split('/').pop()!)
  Object.defineProperty(file, 'webkitRelativePath', { value: path })
  return file
}

const FILES = ['Haus/EG.pdf', 'Haus/EG.dwg', 'Haus/Post/Anfrage.eml', 'Haus/Modell.rvt', 'Haus/film.mov', 'Haus/Alt/EG.pdf', 'Haus/Honorar.pdf'].map((path) => pathed(path))
const refusalOf = (file: File) => (file.name.endsWith('.mov') ? ('type' as never) : null)

describe('choiceOutcome', () => {
  it('counts what goes up, and what is kept without being read, by kind', () => {
    expect(choiceOutcome(buildChosenTree(FILES), new Set(), null, refusalOf)).toMatchObject({
      uploading: 6,
      size: 60,
      staying: 1,
      refused: 1,
      unread: { mails: 1, drawings: 1, others: 1 },
    })
  })

  it('counts a folder left out and a file held back as staying', () => {
    const preview = { held: [{ file: FILES[6] }] } as unknown as Parameters<typeof choiceOutcome>[2]
    expect(choiceOutcome(buildChosenTree(FILES), new Set(['Haus/Alt']), preview, refusalOf)).toMatchObject({ uploading: 4, held: 1, staying: 3 })
  })
})
