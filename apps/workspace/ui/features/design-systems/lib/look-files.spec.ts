/**
 * @vitest-environment node
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { takeLookFiles } from './look-files'

const MAIN = 'application/vnd.openxmlformats-officedocument.'
const office = (name: string, main: string) =>
  new File([zipSync({ '[Content_Types].xml': strToU8(`<Types><Override ContentType="${MAIN}${main}"/></Types>`), 'word/a.xml': strToU8('a') }) as Uint8Array<ArrayBuffer>], name)

describe('takeLookFiles', () => {
  it.each([
    ['Letter.dotx', 'wordprocessingml.template.main+xml', 'Letter.docx', 'wordprocessingml.document.main+xml'],
    ['Deck.POTX', 'presentationml.template.main+xml', 'Deck.pptx', 'presentationml.presentation.main+xml'],
  ])('hands the template %s over as the document it opens as', async (name, main, asName, asMain) => {
    const { taken, refused } = await takeLookFiles([office(name, main)])
    expect(refused).toEqual([])
    expect(taken[0].name).toBe(asName)
    const parts = unzipSync(new Uint8Array(await taken[0].arrayBuffer()))
    expect(strFromU8(parts['[Content_Types].xml'])).toContain(`${MAIN}${asMain}`)
    expect(strFromU8(parts['word/a.xml'])).toBe('a')
  })

  it('names what it cannot take, a broken template included, and keeps the rest', async () => {
    const pdf = new File(['x'], 'Letter.pdf')
    const { taken, refused } = await takeLookFiles([pdf, new File(['x'], 'Logo.ai'), new File(['x'], 'Broken.dotx')])
    expect(taken).toEqual([pdf])
    expect(refused).toEqual(['Logo.ai', 'Broken.dotx'])
  })
})
