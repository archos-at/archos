import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { identityOf } from '../src/folders/anchored.ts'
import { extract } from '../src/text/extract.ts'
import { kindOf } from '../src/text/kinds.ts'
import { unpackRtf } from '../src/text/mail.ts'
import { unpackPages } from '../src/text/packed.ts'
import type { ReadText, TextState } from '../src/text/store.ts'
import { madeArchive, madeCompoundFile, madePdf, madeWord, wordParagraph } from './made-files.ts'
import { temporaryFolder } from './office.ts'

interface Read {
  state: TextState
  pages: number
  gaps: number[]
  text: string[]
}

async function read(at: string): Promise<Read> {
  const { state, pages, gaps, original } = await extract({ real: at, identity: identityOf(lstatSync(at)), kind: kindOf(at) as NonNullable<ReturnType<typeof kindOf>> }) as ReadText
  return { state, pages, gaps, text: original ? unpackPages(original) : [] }
}

function readMade(name: string, content: string | Buffer): Promise<Read> {
  const at = path.join(temporaryFolder(), name)
  writeFileSync(at, content)
  return read(at)
}

const file = (name: string): string => fileURLToPath(new URL(`files/${name}`, import.meta.url))
const MINUTES = 'Protokoll der 14. Baubesprechung\nDie Tür T04 wird als EI2 30-C ausgeführt. Größe 90 × 210 cm.\nTür\tBreite\tMaßnahme\nT04\t90\tBrandschutz prüfen\nNächster Termin am 18. Dezember 2026.'

describe('files an office program wrote', () => {
  it.each(['minutes.docx', 'minutes.doc', 'minutes.odt', 'minutes.rtf'])('%s', async (name) => {
    const { state, text } = await read(file(name))
    expect(state).toBe('text')
    expect(text.map((page) => page.replace(/\u00a0/g, ' '))).toEqual([MINUTES])
  })

  it.each(['doors.xlsx', 'doors.xls'])('%s: a page for each sheet, dates as dates, results of formulas', async (name) => {
    expect((await read(file(name))).text).toEqual(['Türliste\nTür\tDatum\tBreite\nT04\t2026-12-18\t90.5', 'Räume\nKüche\t42'])
  })

  it('slides, before and after 2007', async () => {
    const slides = ['Wettbewerb Lindengasse', 'Schnitt und Höhenlage']
    expect((await read(file('slides.pptx'))).text).toEqual(slides)
    expect((await readMade('slides.ppt', zstdDecompressSync(readFileSync(file('slides.ppt.zst'))))).text).toEqual(slides)
  })
})

describe('Word', () => {
  it('counts pages where Word noted them, and leaves out what was deleted or said twice', async () => {
    const { text } = await readMade('a.docx', madeWord([
      wordParagraph('Seite eins'),
      '<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:lastRenderedPageBreak/><w:t>Seite &amp; zwei</w:t></w:r><w:del><w:r><w:delText>weg</w:delText></w:r></w:del></w:p>',
      '<w:p><mc:AlternateContent><mc:Choice><w:t>Kasten</w:t></mc:Choice><mc:Fallback><w:t>Kasten</w:t></mc:Fallback></mc:AlternateContent></w:p>',
    ].join('')))
    expect(text).toEqual(['Seite eins', 'Seite & zwei\nKasten'])
  })

  it('tells an empty letter from pasted pictures', async () => {
    expect(await readMade('leer.docx', madeWord(wordParagraph('')))).toMatchObject({ state: 'empty', pages: 1 })
    expect(await readMade('bild.docx', madeWord(wordParagraph(''), { 'word/media/image1.jpeg': 'jpeg' }))).toMatchObject({ state: 'no_text' })
  })
})

describe('PDF', () => {
  it('reads page by page and tells a scan from an empty page', async () => {
    const mixed = madePdf([{ text: ['Bescheid', 'Zahl 2024-017 (Größe)'] }, 'scan', 'blank', 'drawing'])
    expect(await readMade('bescheid.pdf', mixed)).toEqual({ state: 'text', pages: 4, gaps: [2, 4], text: ['Bescheid\nZahl 2024-017 (Größe)', '', '', ''] })
    expect(await readMade('scan.pdf', madePdf(['scan', 'scan']))).toMatchObject({ state: 'no_text', pages: 2 })
    expect(await readMade('leer.pdf', madePdf(['blank']))).toMatchObject({ state: 'empty', pages: 1 })
  })

  it('says of one with a password that it is locked', async () => {
    expect((await read(file('locked.pdf'))).state).toBe('locked')
  })

  it('survives a damaged one', async () => {
    const whole = madePdf([{ text: ['Anfang'] }, { text: ['Ende'] }])
    const misdirected = Buffer.concat([whole.subarray(0, whole.indexOf('startxref')), Buffer.from('startxref\n99\n%%EOF')])
    expect((await readMade('falsches-verzeichnis.pdf', misdirected)).text).toEqual(['Anfang', 'Ende'])
    expect((await readMade('kaputt.pdf', Buffer.alloc(5000, 7))).state).toBe('unreadable')
    expect((await readMade('null.pdf', '')).state).toBe('empty')
  })
})

describe('plain text and mail', () => {
  it('reads what Windows wrote and what everybody writes', async () => {
    expect((await readMade('a.txt', Buffer.from('T\xfcr', 'latin1'))).text).toEqual(['Tür'])
    expect((await readMade('b.txt', 'Tür')).text).toEqual(['Tür'])
    expect((await readMade('c.csv', Buffer.from('\ufeffTür;1', 'utf16le'))).text).toEqual(['Tür;1'])
  })

  it('reads a mail with its head and the names of what hangs on it', async () => {
    const mail = ['From: =?utf-8?Q?J=C3=BCrgen?= <j@example.com>', 'To: buero@example.com', 'Subject: =?iso-8859-1?Q?T=FCr_T04?=', 'Date: Fri, 18 Dec 2026 10:00:00 +0100', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=x', '', '--x', 'Content-Type: text/html; charset=utf-8', '', '<style>p{}</style><p>Bitte pr&uuml;fen</p>', '--x', 'Content-Type: application/pdf', 'Content-Disposition: attachment; filename="S-101.pdf"', '', 'x', '--x--'].join('\r\n')
    const [text] = (await readMade('a.eml', mail)).text
    expect(text).toContain('From: Jürgen <j@example.com>')
    expect(text).toContain('Subject: Tür T04')
    expect(text).toContain('Attachments: S-101.pdf')
    expect(text).toContain('Bitte prüfen')
    expect(text).not.toContain('p{}')
  })

  it('reads a message out of Outlook', async () => {
    const wide = (text: string): Buffer => Buffer.from(text, 'utf16le')
    const properties = Buffer.alloc(48)
    properties.writeUInt16LE(0x40, 32)
    properties.writeUInt16LE(0x39, 34)
    properties.writeBigUInt64LE((BigInt(Date.parse('2026-12-18T09:00:00Z')) + 11_644_473_600_000n) * 10_000n, 40)
    const message = {
      '__properties_version1.0': properties,
      '__substg1.0_0037001F': wide('Tür T04'),
      '__substg1.0_0C1A001F': wide('Jürgen'),
      '__substg1.0_0E04001F': wide('Büro'),
      '__substg1.0_1000001F': wide('Bitte prüfen'),
      '__attach_version1.0_#00000000/__substg1.0_3707001F': wide('S-101 Schnitt.pdf'),
    }
    expect((await readMade('a.msg', madeCompoundFile(message))).text).toEqual(['From: Jürgen\nTo: Büro\nDate: 2026-12-18T09:00:00.000Z\nSubject: Tür T04\nAttachments: S-101 Schnitt.pdf\n\nBitte prüfen'])
  })

  it('unpacks what Outlook packs', () => {
    // The example of MS-OXRTFCP, section 3.1.1
    const packed = Buffer.from('2d0000002b0000004c5a4675f1c5c7a703000a007263706731323542320af32068656c090020627705b06c647d0a800fa0', 'hex')
    expect(unpackRtf(packed).toString('latin1')).toBe('{\\rtf1\\ansi\\ansicpg1252\\pard hello world}\r\n')
  })
})

describe('what is not what it is called', () => {
  it('reads a .doc that is RTF and an .xls that is a web page', async () => {
    expect((await readMade('alt.doc', '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}T\\\'fcr \\u8364?\\par Ende}')).text).toEqual(['Tür €\nEnde'])
    expect((await readMade('export.xls', '<html><body><table><tr><td>Tür</td><td>90</td></tr></table></body></html>')).text[0]).toContain('Tür\t90')
  })

  it('names a locked Office file, and refuses a stranger and a bomb', async () => {
    expect((await readMade('zu.docx', madeCompoundFile({ EncryptedPackage: Buffer.from('x'), EncryptionInfo: Buffer.from('y') }))).state).toBe('locked')
    expect((await readMade('fremd.docx', madeArchive({ 'a.txt': 'a' }))).state).toBe('unreadable')
    expect((await readMade('bombe.docx', madeWord('x'.repeat(1000), { 'word/footnotes.xml': 'y' }))).state).not.toBe('locked')
    expect((await readMade('bombe2.xlsx', madeArchive({ 'xl/workbook.xml': Buffer.alloc(2_000_000, 32) }, 1000))).state).toBe('unreadable')
  })
})
