import { createZip } from '@/lib/bim/zip'
import { escapeXml } from '@/lib/documents/ooxml-provenance'
import { EMOJI } from '../page-icon'
import { FACES, INK, LINE_HEIGHT, SHEET, TEXT, type Face } from './look'
import { SIGN_HEIGHT } from './signs'

const TWIPS = 15
const EMU = 9525
const HALF_POINTS = 1.5
const EIGHTHS_OF_A_POINT = 6
const ODD_EMOJI = /^(?:\p{Emoji_Presentation}|\p{Regional_Indicator})|\uFE0F|\u20E3/u
const EACH_EMOJI = new RegExp(`(${EMOJI})`, 'gu')

const twips = (px: number): number => Math.round(px * TWIPS)

/** Where a block stands: what is free from the left edge on, and how much of it. */
export interface Frame {
  readonly left: number
  readonly width: number
}

const NARROWEST = 24
export const within = (width: number): Frame => ({ left: 0, width: Math.max(NARROWEST, width) })
export const inset = ({ left, width }: Frame, by: number): Frame => ({ ...within(width - by), left: left + by })

export interface Look {
  readonly face?: Face
  readonly size?: number
  readonly ink?: string
  readonly fill?: string
  readonly italic?: boolean
  readonly struck?: boolean
  readonly underlined?: boolean
  readonly raised?: boolean
}

export interface Picture {
  readonly bytes: Uint8Array
  readonly width: number
  readonly height: number
}

function runLook({ face = 'text', size = TEXT, ink, fill, italic, struck, underlined, raised }: Look): string {
  const font = FACES[face]
  const points = Math.round(size * HALF_POINTS)
  return [
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}"/>`,
    italic ? '<w:i/>' : '',
    struck ? '<w:strike/>' : '',
    ink ? `<w:color w:val="${ink}"/>` : '',
    `<w:sz w:val="${points}"/><w:szCs w:val="${points}"/>`,
    underlined ? `<w:u w:val="single" w:color="${INK.edge}"/>` : '',
    fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : '',
    raised ? '<w:vertAlign w:val="superscript"/>' : '',
  ].join('')
}

const written = (text: string, look: Look): string =>
  text === '' ? '' : `<w:r><w:rPr>${runLook(look)}</w:rPr>${text.split('\n').map((line) => `<w:t xml:space="preserve">${escapeXml(line)}</w:t>`).join('<w:br/>')}</w:r>`

export const words = (text: string, look: Look = {}): string =>
  text
    .split(EACH_EMOJI)
    .map((part) => written(part, ODD_EMOJI.test(part) ? { ...look, face: 'emoji', italic: false, underlined: false } : look))
    .join('')

export const TAB = '<w:r><w:tab/></w:r>'

export interface LineLook {
  readonly frame?: Frame
  readonly before?: number
  readonly after?: number
  readonly size?: number
  readonly hanging?: number
  readonly align?: 'left' | 'center' | 'right' | null
  readonly keepNext?: boolean
  readonly ruled?: boolean
}

export function line(content: string, { frame, before = 0, after = 0, size = TEXT, hanging = 0, align, keepNext, ruled }: LineLook = {}): string {
  const look = [
    keepNext ? '<w:keepNext/>' : '',
    ruled ? `<w:pBdr><w:bottom w:val="single" w:sz="${EIGHTHS_OF_A_POINT}" w:space="1" w:color="${INK.line}"/></w:pBdr>` : '',
    hanging ? `<w:tabs><w:tab w:val="left" w:pos="${twips((frame?.left ?? 0) + hanging)}"/></w:tabs>` : '',
    `<w:spacing w:before="${twips(before)}" w:after="${twips(after)}" w:line="${twips(size * LINE_HEIGHT)}" w:lineRule="atLeast"/>`,
    `<w:ind w:left="${twips((frame?.left ?? 0) + hanging)}" w:hanging="${twips(hanging)}"/>`,
    align ? `<w:jc w:val="${align}"/>` : '',
    '<w:textAlignment w:val="center"/>',
  ].join('')
  return `<w:p><w:pPr>${look}</w:pPr>${content}</w:p>`
}

export const gap = (px: number): string =>
  `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${twips(px)}" w:lineRule="exact"/></w:pPr><w:r><w:rPr><w:sz w:val="2"/></w:rPr></w:r></w:p>`

const EDGES = ['top', 'left', 'bottom', 'right'] as const
type Edge = (typeof EDGES)[number]

export interface Cell {
  readonly content: string
  readonly width: number
  readonly fill?: string
  readonly edges?: Partial<Record<Edge, string>>
  readonly isDashed?: boolean
  readonly inside?: Partial<Record<Edge, number>>
}

const cellOf = ({ content, width, fill, edges = {}, isDashed = false, inside = {} }: Cell): string => {
  const borders = EDGES.map((edge) => (edges[edge] ? `<w:${edge} w:val="${isDashed ? 'dashed' : 'single'}" w:sz="${EIGHTHS_OF_A_POINT}" w:space="0" w:color="${edges[edge]}"/>` : `<w:${edge} w:val="nil"/>`)).join('')
  const margins = EDGES.map((edge) => `<w:${edge} w:w="${twips(inside[edge] ?? 0)}" w:type="dxa"/>`).join('')
  const look = `<w:tcW w:w="${twips(Math.max(1, width))}" w:type="dxa"/><w:tcBorders>${borders}</w:tcBorders>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}<w:tcMar>${margins}</w:tcMar>`
  return `<w:tc><w:tcPr>${look}</w:tcPr>${content.endsWith('</w:p>') ? content : content + gap(1)}</w:tc>`
}

export const ALL_EDGES = (ink: string): Record<Edge, string> => ({ top: ink, left: ink, bottom: ink, right: ink })

export interface Row {
  readonly cells: readonly Cell[]
  readonly repeats?: boolean
}

export function grid({ left }: Frame, rows: readonly Row[]): string {
  const widths = rows[0]?.cells.map(({ width }) => width) ?? []
  const look = `<w:tblW w:w="${twips(widths.reduce((sum, width) => sum + width, 0))}" w:type="dxa"/><w:tblInd w:w="${twips(left)}" w:type="dxa"/><w:tblLayout w:type="fixed"/>`
  const columns = widths.map((width) => `<w:gridCol w:w="${twips(width)}"/>`).join('')
  const body = rows.map(({ cells, repeats }) => `<w:tr>${repeats ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.map(cellOf).join('')}</w:tr>`).join('')
  return `<w:tbl><w:tblPr>${look}</w:tblPr><w:tblGrid>${columns}</w:tblGrid>${body}</w:tbl>`
}

const DECLARED = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PARTS = 'application/vnd.openxmlformats-officedocument.wordprocessingml'

const CONTENT_TYPES = `${DECLARED}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="svg" ContentType="image/svg+xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="${PARTS}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${PARTS}.styles+xml"/><Override PartName="/word/settings.xml" ContentType="${PARTS}.settings+xml"/></Types>`
const PACKAGE_RELATIONS = `${DECLARED}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`
const STYLES = `${DECLARED}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr>${runLook({ ink: INK.text })}</w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`
const SETTINGS = `${DECLARED}<w:settings xmlns:w="${W}"><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`
const SECTION = `<w:sectPr><w:pgSz w:w="${twips(SHEET.width)}" w:h="${twips(SHEET.height)}"/><w:pgMar w:top="${twips(SHEET.top)}" w:right="${twips(SHEET.side)}" w:bottom="${twips(SHEET.bottom)}" w:left="${twips(SHEET.side)}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`

export class PictureParts {
  private readonly media: { path: string; content: string | Uint8Array }[] = []
  private readonly known = new Map<string | Uint8Array, string>()
  private readonly links: string[] = []
  private shown = 0

  private relationOf(content: string | Uint8Array): string {
    const before = this.known.get(content)
    if (before) return before
    const path = `media/${this.media.length + 1}.${typeof content === 'string' ? 'svg' : 'jpeg'}`
    this.media.push({ path, content })
    const id = `picture${this.media.length}`
    this.known.set(content, id)
    return id
  }

  linked(content: string, url: string | null): string {
    if (url === null) return content
    if (!this.links.includes(url)) this.links.push(url)
    return `<w:hyperlink r:id="link${this.links.indexOf(url) + 1}">${content}</w:hyperlink>`
  }

  sign(svg: string, size: number): string {
    return this.show(svg, size, size * SIGN_HEIGHT)
  }

  picture({ bytes, width, height }: Picture): string {
    return this.show(bytes, width, height, `<a:ln w="${EMU}"><a:solidFill><a:srgbClr val="${INK.line}"/></a:solidFill></a:ln>`)
  }

  private show(content: string | Uint8Array, width: number, height: number, edge = ''): string {
    this.shown += 1
    const [cx, cy] = [Math.round(width * EMU), Math.round(height * EMU)]
    return (
      `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${this.shown}" name="picture ${this.shown}"/>` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${this.shown}" name="picture ${this.shown}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${this.relationOf(content)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${edge}</pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
    )
  }

  wordFile(body: string): Uint8Array {
    const relations = [
      ...this.media.map(({ path }, at) => `<Relationship Id="picture${at + 1}" Type="${R}/image" Target="${path}"/>`),
      ...this.links.map((url, at) => `<Relationship Id="link${at + 1}" Type="${R}/hyperlink" Target="${escapeXml(url)}" TargetMode="External"/>`),
    ].join('')
    const drawing = 'http://schemas.openxmlformats.org/drawingml/2006'
    return createZip([
      { path: '[Content_Types].xml', content: CONTENT_TYPES },
      { path: '_rels/.rels', content: PACKAGE_RELATIONS },
      { path: 'word/document.xml', content: `${DECLARED}<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="${drawing}/wordprocessingDrawing" xmlns:a="${drawing}/main" xmlns:pic="${drawing}/picture"><w:body>${body}${SECTION}</w:body></w:document>` },
      { path: 'word/styles.xml', content: STYLES },
      { path: 'word/settings.xml', content: SETTINGS },
      {
        path: 'word/_rels/document.xml.rels',
        content: `${DECLARED}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}/settings" Target="settings.xml"/>${relations}</Relationships>`,
      },
      ...this.media.map(({ path, content }) => ({ path: `word/${path}`, content })),
    ])
  }
}
