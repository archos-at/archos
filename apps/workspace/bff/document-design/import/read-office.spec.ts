/**
 * @vitest-environment node
 */
import { strToU8, zipSync } from 'fflate'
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
