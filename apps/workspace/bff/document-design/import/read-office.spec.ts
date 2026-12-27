/**
 * @vitest-environment node
 */
import { strFromU8, strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { readOfficeFile } from './read-office'

const colors = (accent: string) =>
  ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3'].map((slot) => `<a:${slot}><a:srgbClr val="${slot === 'accent1' ? accent : '222222'}"/></a:${slot}>`).join('')

function letterhead(scheme: string, headingRun: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    'word/document.xml': strToU8('<w:document xmlns:w="w"><w:body/></w:document>'),
    'word/theme/theme1.xml': strToU8(`<a:theme xmlns:a="a" name="Office"><a:themeElements><a:clrScheme name="${scheme}">${colors('1F6B52')}</a:clrScheme></a:themeElements></a:theme>`),
    'word/styles.xml': strToU8(
      `<w:styles xmlns:w="w"><w:style w:type="paragraph" w:styleId="H"><w:name w:val="Heading Base"/><w:rPr><w:b/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/><w:basedOn w:val="H"/><w:rPr>${headingRun}<w:sz w:val="32"/></w:rPr></w:style></w:styles>`,
    ),
  })
}

const language = (scheme: string, headingRun: string) => {
  const { slots } = readOfficeFile('Letterhead.docx', letterhead(scheme, headingRun))
  return { titles: slots.get('language.titles')?.value, accent: slots.get('language.accent')?.value }
}

describe('the design language an office’s own letterhead speaks', () => {
  it('reads bold headings in the office’s colour, inherited or named', () => {
    expect(language('Atelier Nord', '<w:color w:val="1F6B52" w:themeColor="accent1"/>')).toEqual({ titles: 'strong', accent: 'titles' })
    expect(language('Atelier Nord', '<w:color w:val="1F6B52"/>')).toEqual({ titles: 'strong', accent: 'titles' })
  })

  it('reads headings that stay plain', () => {
    expect(language('Atelier Nord', '<w:b w:val="0"/><w:color w:val="222222"/>')).toEqual({ titles: 'quiet', accent: undefined })
  })

  it('takes nothing from the blue headings Word gives every file', () => {
    expect(language('Office', '<w:color w:val="1F6B52" w:themeColor="accent1"/>').accent).toBeUndefined()
  })
})

const PNG = new Uint8Array(33)
PNG.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
new DataView(PNG.buffer).setUint32(16, 640)
new DataView(PNG.buffer).setUint32(20, 160)

const run = (properties: string) => `<w:rPr>${properties}</w:rPr>`
const styleOf = (name: string, paragraph: string, properties: string) =>
  `<w:style w:type="paragraph" w:styleId="${name}"><w:name w:val="${name}"/><w:pPr>${paragraph}</w:pPr>${run(properties)}</w:style>`
const row = (fill: string | null) => `<w:tr>${`<w:tc><w:tcPr>${fill ? `<w:shd w:val="clear" w:fill="${fill}"/>` : ''}</w:tcPr><w:p/></w:tc>`.repeat(2)}</w:tr>`
const table = (borders: string, fills: (string | null)[]) => `<w:tbl><w:tblPr><w:tblBorders>${borders}</w:tblBorders></w:tblPr>${fills.map(row).join('')}</w:tbl>`
const picture = '<w:r><w:drawing><wp:inline><a:blip r:embed="rId1"/></wp:inline></w:drawing></w:r>'

interface Parts {
  readonly styles?: string
  readonly body?: string
  readonly margins?: string
  readonly furniture?: Record<string, string>
}

function read({ styles = '', body = '', margins = 'w:left="1134" w:right="1134"', furniture = {} }: Parts) {
  const rels = strToU8('<Relationships><Relationship Id="rId1" Type="image" Target="media/logo.png"/></Relationships>')
  return readOfficeFile(
    'Report.docx',
    zipSync({
      '[Content_Types].xml': strToU8('<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
      'word/document.xml': strToU8(`<w:document><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar ${margins}/></w:sectPr></w:body></w:document>`),
      'word/theme/theme1.xml': strToU8(`<a:theme name="Office"><a:clrScheme name="Office">${colors('156082')}</a:clrScheme></a:theme>`),
      'word/styles.xml': strToU8(`<w:styles>${styles}</w:styles>`),
      'word/media/logo.png': PNG,
      ...Object.fromEntries(Object.entries(furniture).flatMap(([name, xml]) => [[`word/${name}.xml`, strToU8(xml)], [`word/_rels/${name}.xml.rels`, rels]])),
    }),
  )
}

const said = (reading: ReturnType<typeof read>, slot: string) => reading.slots.get(slot)?.value

describe('what an office’s page shows without a theme that says so', () => {
  it('reads faces, the colour of headings, alignment, capitals and the room above a title', () => {
    const reading = read({
      styles:
        styleOf('Normal', '', '<w:rFonts w:ascii="Akkurat"/>') +
        styleOf('Title', '<w:jc w:val="center"/><w:spacing w:before="1701"/>', '<w:caps/>') +
        styleOf('heading 1', '', '<w:rFonts w:ascii="Akkurat Bold"/><w:color w:val="7A1F1F"/>'),
    })
    expect(reading.faces.map(({ slot, family }) => [slot, family])).toEqual([['body', 'Akkurat'], ['heading', 'Akkurat Bold']])
    expect([said(reading, 'color.accent'), said(reading, 'language.accent'), said(reading, 'language.align')]).toEqual(['#7a1f1f', 'titles', 'center'])
    expect(reading.notes.join('\n')).toMatch(/capitals[\s\S]*30 mm above its title/)
  })

  it('takes no colour from the blue Word writes out by itself, nor from grey', () => {
    for (const value of ['2F5496', '404040']) expect(said(read({ styles: styleOf('heading 1', '', `<w:color w:val="${value}"/>`) }), 'color.accent')).toBeUndefined()
  })

  it.each([
    ['lines', table('<w:insideH w:val="single"/>', [null, null, null])],
    ['bands', table('', [null, 'F0F0F0', null])],
    ['grid', table('<w:insideV w:val="single"/>', [null, null, null])],
    ['head', table('', ['7A1F1F', null, null])],
  ])('reads a table ruled by %s', (choice, body) => {
    expect(said(read({ body }), 'language.tables')).toBe(choice)
  })

  it('names a head row in another colour than the accent, and passes over a table that only lays out a letterhead', () => {
    const grey = read({ body: table('', ['D9D9D9', null, null]) })
    expect(said(grey, 'language.tables')).toBe('lines')
    expect(grey.notes.join('\n')).toContain('#d9d9d9')
    expect(said(read({ body: table('<w:insideV w:val="single"/>', [null]) }), 'language.tables')).toBeUndefined()
  })

  it.each([
    ['top-right', { header1: `<w:hdr><w:p><w:pPr><w:jc w:val="right"/></w:pPr>${picture}</w:p></w:hdr>` }],
    ['top-left', { header1: `<w:hdr><w:p>${picture}</w:p></w:hdr>` }],
    ['bottom-right', { footer1: `<w:ftr><w:p><w:r><w:tab/></w:r><w:r><w:tab/></w:r>${picture}</w:p></w:ftr>` }],
    ['bottom-left', { footer1: `<w:ftr><w:p><w:drawing><wp:anchor><wp:positionH><wp:posOffset>360000</wp:posOffset></wp:positionH><wp:extent cx="900000"/><a:blip r:embed="rId1"/></wp:anchor></w:drawing></w:p></w:ftr>` }],
  ])('takes a picture as the logo, %s', (place, furniture) => {
    const reading = read({ furniture })
    expect(said(reading, 'language.logo')).toBe(place)
    const logo = reading.files.find((file) => file.kind === 'logo')
    expect(logo).toMatchObject({ path: 'assets/logo.svg', slot: 'assets.logo', mediaType: 'image/svg+xml' })
    expect(strFromU8(logo?.bytes ?? new Uint8Array())).toMatch(/viewBox="0 0 640 160".*href="data:image\/png;base64,iVBORw0KGgo/)
  })

  it('names unequal margins and what the footer prints', () => {
    const reading = read({ margins: 'w:left="1985" w:right="1134"', furniture: { footer1: '<w:ftr><w:p><w:r><w:t>Atelier Nord &amp; Partner</w:t></w:r></w:p></w:ftr>' } })
    expect(said(reading, 'page.margin.side')).toBe(27.5)
    expect(reading.notes.join('\n')).toMatch(/35 mm on the left and 20 mm on the right[\s\S]*footer: “Atelier Nord & Partner”/)
  })
})
