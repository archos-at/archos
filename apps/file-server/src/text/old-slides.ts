import { Locked, type Pages, Unreadable } from './binary.ts'
import type { CompoundFile } from './compound-file.ts'

const SLIDE = 0x03ee
const NOTES = 0x03f0
const MASTER = 0x03f8
const OUTLINE = 0x0ff0
const OUTLINE_SLIDE = 0x03f3
const WIDE_TEXT = 0x0fa0
const NARROW_TEXT = 0x0fa8
const PICTURE = 0xf01d
const CONTAINER = 0x0f

/** Titles and lists stand in one outline for all slides, free text boxes in the slides themselves. */
export function readOldSlides(file: CompoundFile): Pages {
  const show = file.stream('PowerPoint Document')
  if (!show) throw new Unreadable('no presentation')
  if (file.names().includes('EncryptedSummary')) throw new Locked()
  const outline: string[] = []
  const slides: { text: string; pictures: boolean }[] = []

  const read = (from: number, to: number, write: (text: string) => void, picture: () => void, outlined: boolean): void => {
    for (let at = from; at + 8 <= to; ) {
      const head = show.readUInt16LE(at)
      const type = show.readUInt16LE(at + 2)
      const start = at + 8
      const end = Math.min(to, start + show.readUInt32LE(at + 4))
      if (type === SLIDE) {
        const slide = { text: '', pictures: false }
        slides.push(slide)
        read(start, end, (text) => (slide.text += text), () => (slide.pictures = true), false)
      } else if (type === OUTLINE) {
        if (head >> 4 === 0) read(start, end, (text) => (outline[outline.length - 1] += text), () => {}, true)
      } else if (type === OUTLINE_SLIDE && outlined) outline.push('')
      else if (type === WIDE_TEXT) write(`${show.toString('utf16le', start, end)}\n`)
      else if (type === NARROW_TEXT) write(`${show.toString('latin1', start, end)}\n`)
      else if (type === PICTURE) picture()
      else if ((head & CONTAINER) === CONTAINER && type !== NOTES && type !== MASTER) read(start, end, write, picture, outlined)
      at = end
    }
  }
  read(0, show.length, () => {}, () => {}, false)
  const readable = (text: string): string => text.replace(/\r/g, '\n').replace(/\u000b/g, '\n').trim()
  return Array.from({ length: Math.max(slides.length, outline.length) }, (_, index) => {
    const text = [outline[index] ?? '', slides[index]?.text ?? ''].map(readable).filter(Boolean).join('\n')
    return text === '' && slides[index]?.pictures ? null : text
  })
}
