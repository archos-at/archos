// @disk-inputs: shared/document-design/default/**
/**
 * @vitest-environment node
 *
 * design-system-import through the door:
 * an outside agent sends the office's own letterhead, template and a past PDF, built
 * here, or names the documents the office keeps them as, and gets a proposal that
 * design-system-check accepts as it is and design-system-create saves unchanged. The
 * tables, the file service, project membership and folder permits are in-memory
 * stand-ins; everything above them, getAccessibleDocument included, runs as built.
 */
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const tables = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>>(),
  documents: new Map<string, { organizationId: string }>(),
  stored: new Map<string, Uint8Array>(),
  sources: [] as ReadonlyMap<string, Uint8Array>[],
}))
const OWN_PROJECT = 'proj-1'
const HR_FOLDER = 'folder-hr'

vi.mock('@/lib/document-design/repository', () => ({
  insertDesignSystem: async (organizationId: string, values: Record<string, unknown>, write: { source: ReadonlyMap<string, Uint8Array> }) => {
    tables.sources.push(write.source)
    const row = { ...values, id: randomUUID(), organizationId, createdAt: new Date(), updatedAt: new Date() }
    tables.rows.set(row.id, row)
    return row
  },
}))
vi.mock('@/lib/organizations/repository', () => ({ findOrganization: vi.fn() }))
vi.mock('@/lib/documents/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/documents/repository')>()),
  findDocumentInOrg: async (documentId: string, organizationId: string) => {
    const row = tables.documents.get(documentId)
    return row?.organizationId === organizationId ? row : null
  },
  folderIsInBin: async () => false,
}))
vi.mock('@/lib/authz/projects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/projects')>()),
  requireProjectAccess: async (_session: unknown, projectId: string) => {
    if (projectId !== OWN_PROJECT) throw new (await import('@/lib/api/errors')).NotFoundError()
    return { role: 'project-viewer', closed: false, readsBecauseClosed: false }
  },
}))
vi.mock('@/lib/authz/folder-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/folder-access')>()),
  isFolderVisibleTo: async (_session: unknown, _projectId: string, folderId: string | null) => folderId !== HR_FOLDER,
}))
vi.mock('@/lib/files/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/files/client')>()
  return { ...original, files: { ...original.files, bytes: vi.fn(async (_organizationId: string, fileId: string) => new Response(tables.stored.get(fileId) as BodyInit)) } }
})
vi.mock('@/lib/base-knowledge/text-guard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/base-knowledge/text-guard')>()),
  licenceOfDocument: async () => null,
}))
vi.mock('@/lib/download-log/service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/download-log/service')>()),
  recordDocumentAccess: vi.fn(async () => undefined),
}))

import { findOperation } from '@/lib/agent-api/catalog'
import { callOperation } from '@/lib/agent-api/dispatch'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import type { Organization } from '@/lib/db/schema/organizations'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { files } from '@/lib/files/client'
import { findOrganization } from '@/lib/organizations/repository'
import { makeDocument } from '@/test-utils/db-fixtures'

const FONTS = join(process.cwd(), 'shared', 'document-design', 'default', 'fonts')
const FONT_KEY = '{6C3F2A1B-9D4E-4F5A-8B7C-0E1D2C3B4A59}'
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'

const member: AuthorizedSession = {
  userId: 'user-1',
  email: 'test@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'member',
  permissions: [],
  featureFlags: null,
}
const designer: AuthorizedSession = { ...member, userId: 'user-2', permissions: ['org:design-systems:manage'] }

type Source = { slot: string; value: unknown; source: string | null; original?: string }
type Imported = {
  from: string
  design: { name: string; color: Record<string, { value: string }> & { series: { value: string }[] }; type: { print: Record<string, { size: number; leading: number }>; slide: Record<string, number> }; page: { size: string; margin: Record<string, number> } }
  readme: string
  sources: Source[]
  lifted: { slot: string; from: string; to: string }[]
  faces: { slot: string; family: string; source: string; files: string[] }[]
  files: { kind: string; path: string | null; slot: string | null; family?: string; weight?: number; embedding?: string; documentId: string | null; contentBase64: string | null }[]
  notes: string[]
}

async function call(name: string, input: Record<string, unknown>, session: AuthorizedSession = designer) {
  const op = findOperation(name)
  if (!op) throw new Error(`${name} is not in the catalog`)
  return callOperation(op, { idempotencyKey: randomUUID(), ...input }, session)
}

const asFile = (name: string, bytes: Uint8Array) => ({ name, contentBase64: Buffer.from(bytes).toString('base64') })

function kept(bytes: Uint8Array, overrides: Partial<Document>): { documentId: string } {
  const document = makeDocument({
    id: randomUUID(),
    organizationId: member.organizationId,
    projectId: OWN_PROJECT,
    fileId: randomUUID(),
    fileSize: bytes.byteLength,
    screeningOutcome: 'clean',
    ...overrides,
  })
  tables.documents.set(document.id, document)
  tables.stored.set(document.fileId as string, bytes)
  return { documentId: document.id }
}

function theme(name: string, colors: Record<string, string>, fonts: { major: string; minor: string; scheme: string }): string {
  const slot = (key: string) => `<a:${key}><a:srgbClr val="${colors[key]}"/></a:${key}>`
  const keys = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${name}">` +
    `<a:themeElements><a:clrScheme name="${name}">${keys.map(slot).join('')}</a:clrScheme>` +
    `<a:fontScheme name="${fonts.scheme}"><a:majorFont><a:latin typeface="${fonts.major}"/></a:majorFont><a:minorFont><a:latin typeface="${fonts.minor}"/></a:minorFont></a:fontScheme>` +
    '</a:themeElements></a:theme>'
  )
}

const OFFICE_BLUE = { dk1: '111111', lt1: 'FFFFFF', dk2: '1F2A44', lt2: 'EEF1F5', accent1: '1F4E8C', accent2: '2E6DB4', accent3: '5B7A99', accent4: '3C3C3C', accent5: '0B7A75', accent6: '6B4E9B', hlink: '1F4E8C', folHlink: '5B7A99' }

function obfuscate(bytes: Uint8Array): Uint8Array {
  const hex = FONT_KEY.replace(/[{}-]/g, '')
  const key = Array.from({ length: 16 }, (_, index) => parseInt(hex.slice(30 - index * 2, 32 - index * 2), 16))
  const out = bytes.slice()
  for (let index = 0; index < 32; index += 1) out[index] ^= key[index % 16]
  return out
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rels = (...items: [string, string, string][]) =>
  `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`)
    .join('')}</Relationships>`

async function letterhead(colors: Record<string, string> = OFFICE_BLUE): Promise<Uint8Array> {
  const face = new Uint8Array(await readFile(join(FONTS, 'SourceCodePro-Regular.ttf')))
  const style = (id: string, name: string, size: number | null, extra = '') =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${extra}${size ? `<w:rPr><w:sz w:val="${size}"/></w:rPr>` : ''}</w:style>`
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Default Extension="svg" ContentType="image/svg+xml"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(rels(['rId1', 'officeDocument', 'word/document.xml'])),
    'word/document.xml': strToU8(
      `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>Briefpapier</w:t></w:r></w:p>` +
        '<w:sectPr><w:headerReference w:type="default" r:id="rId9"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="2268" w:right="1134" w:bottom="1418" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>',
    ),
    'word/_rels/document.xml.rels': strToU8(rels(['rId9', 'header', 'header1.xml'], ['rId2', 'styles', 'styles.xml'])),
    'word/styles.xml': strToU8(
      `<?xml version="1.0"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="21"/></w:rPr></w:rPrDefault>` +
        '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
        style('Standard', 'Normal', null) +
        style('Titel', 'Title', 52, '<w:basedOn w:val="Standard"/><w:pPr><w:spacing w:line="240" w:lineRule="auto"/></w:pPr>') +
        style('berschrift1', 'heading 1', 32, '<w:basedOn w:val="Standard"/>') +
        style('berschrift2', 'heading 2', 24, '<w:basedOn w:val="Standard"/>') +
        style('Fuzeile', 'footer', 15, '<w:basedOn w:val="Standard"/>') +
        '</w:styles>',
    ),
    'word/theme/theme1.xml': strToU8(theme('Büro Weiss', colors, { scheme: 'Büro Weiss', major: 'Source Code Pro', minor: 'Corporate Text' })),
    'word/fontTable.xml': strToU8(
      `<?xml version="1.0"?><w:fonts ${W}><w:font w:name="Source Code Pro"><w:embedRegular r:id="rId1" w:fontKey="${FONT_KEY}"/></w:font><w:font w:name="Corporate Text"/></w:fonts>`,
    ),
    'word/_rels/fontTable.xml.rels': strToU8(rels(['rId1', 'font', 'fonts/font1.odttf'])),
    'word/fonts/font1.odttf': obfuscate(face),
    'word/header1.xml': strToU8(
      `<?xml version="1.0"?><w:hdr ${W} xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main"><w:p><w:r><w:drawing><a:blip r:embed="rId1"><a:extLst><a:ext><asvg:svgBlip r:embed="rId2"/></a:ext></a:extLst></a:blip></w:drawing></w:r></w:p></w:hdr>`,
    ),
    'word/_rels/header1.xml.rels': strToU8(rels(['rId1', 'image', 'media/image1.png'], ['rId2', 'image', 'media/image2.svg'])),
    'word/media/image1.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    'word/media/image2.svg': strToU8(LOGO),
  })
}

/** PowerPoint keeps an embedded face as Embedded OpenType: a header whose first fields give its size and the face's, the face at its end. */
function embeddedOpenType(face: Uint8Array): Uint8Array {
  const header = new Uint8Array(82)
  const view = new DataView(header.buffer)
  view.setUint32(0, header.byteLength + face.byteLength, true)
  view.setUint32(4, face.byteLength, true)
  view.setUint32(8, 0x00020001, true)
  return new Uint8Array(Buffer.concat([header, face]))
}

function deckTemplate(face: Uint8Array): Uint8Array {
  const P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.template.main+xml"/></Types>',
    ),
    'ppt/presentation.xml': strToU8(
      `<?xml version="1.0"?><p:presentation ${P} xmlns:r="${REL}"><p:embeddedFontLst><p:embeddedFont><p:font typeface="Source Code Pro"/><p:regular r:id="rId7"/></p:embeddedFont></p:embeddedFontLst></p:presentation>`,
    ),
    'ppt/_rels/presentation.xml.rels': strToU8(rels(['rId7', 'font', 'fonts/font1.fntdata'])),
    'ppt/fonts/font1.fntdata': embeddedOpenType(face),
    'ppt/slideMasters/slideMaster1.xml': strToU8(
      `<?xml version="1.0"?><p:sldMaster ${P}><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="3000"/></a:lvl1pPr></p:titleStyle>` +
        '<p:bodyStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:bodyStyle></p:txStyles></p:sldMaster>',
    ),
    'ppt/theme/theme1.xml': strToU8(
      theme('Office Theme', { ...OFFICE_BLUE, accent1: '7A1F3D' }, { scheme: 'Office', major: 'Calibri Light', minor: 'Calibri' }),
    ),
  })
}

/** A one-page A4 PDF whose title is set in an embedded TrueType face in a brand colour and whose text is dark grey. */
function pastPdf(face: Uint8Array): Uint8Array {
  const content =
    'BT /F1 24 Tf 0.122 0.306 0.549 rg 1 0 0 1 72 760 Tm (Machbarkeitsstudie) Tj ET ' +
    'BT /F1 10 Tf 0.2 0.2 0.2 rg 1 0 0 1 72 700 Tm (Die Studie prueft drei Varianten des Neubaus am Hang.) Tj ET'
  const objects: (string | Uint8Array)[][] = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    ['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>'],
    [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
    ['<< /Type /Font /Subtype /TrueType /BaseFont /SourceCodePro-Regular /FirstChar 32 /LastChar 126 /Encoding /WinAnsiEncoding /FontDescriptor 6 0 R >>'],
    ['<< /Type /FontDescriptor /FontName /SourceCodePro-Regular /Flags 32 /FontBBox [0 -200 600 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 7 0 R >>'],
    [`<< /Length ${face.byteLength} /Length1 ${face.byteLength} >>\nstream\n`, face, '\nendstream'],
  ]
  const parts: Uint8Array[] = []
  let length = 0
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? Buffer.from(part, 'latin1') : part
    parts.push(bytes)
    length += bytes.byteLength
  }
  push('%PDF-1.7\n')
  const offsets = objects.map((object, index) => {
    const at = length
    push(`${index + 1} 0 obj\n`)
    object.forEach(push)
    push('\nendobj\n')
    return at
  })
  const xref = length
  push(
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}` +
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  )
  return new Uint8Array(Buffer.concat(parts))
}

async function imported(entries: ({ name: string; contentBase64: string } | { documentId: string })[]): Promise<Imported> {
  const response = await call('design-system-import', { body: { files: entries } }, member)
  expect(response.status).toBe(200)
  return response.body as Imported
}

/** The proposal passes the check as it is, and create stores exactly it. */
async function savedUnchanged(proposal: Imported): Promise<void> {
  const check = await call('design-system-check', { body: { design: proposal.design, readme: proposal.readme, from: proposal.from } }, member)
  expect(check.body).toEqual({ accepted: true, problems: [], lifted: [] })
  const created = await call('design-system-create', { body: { design: proposal.design, readme: proposal.readme, from: proposal.from } })
  expect(created.status).toBe(201)
  const row = [...tables.rows.values()].at(-1) as { design: unknown; readme: string }
  expect(row.design).toEqual(proposal.design)
  expect(row.readme).toBe(proposal.readme)
}

const sourceOf = (proposal: Imported, slot: string) => proposal.sources.find((entry) => entry.slot === slot)

beforeEach(() => {
  tables.rows.clear()
  tables.documents.clear()
  tables.stored.clear()
  tables.sources.length = 0
  vi.mocked(recordDocumentAccess).mockClear()
  vi.mocked(files.bytes).mockClear()
  vi.mocked(findOrganization).mockResolvedValue({ workosOrganizationId: 'org-1', homeCountry: 'DE' } as Organization)
})

describe('design-system-import proposes the office’s look from its own files', () => {
  it('reads a letterhead’s theme, styles, page, embedded face and logo', async () => {
    const proposal = await imported([asFile('Briefpapier.docx', await letterhead())])
    expect(proposal.from).toBe('platform-default')
    expect(proposal.design.name).toBe('Büro Weiss')
    expect(proposal.design.color.accent.value).toBe('#1f4e8c')
    expect(proposal.design.color.text.value).toBe('#1f2a44')
    expect(proposal.design.color.band.value).toBe('#eef1f5')
    expect(proposal.design.color.series.map((color) => color.value)).toEqual(['#2e6db4', '#5b7a99', '#3c3c3c', '#0b7a75', '#6b4e9b'])
    expect(proposal.design.type.print.title).toEqual({ size: 26, leading: 1 })
    expect(proposal.design.type.print.heading.size).toBe(16)
    expect(proposal.design.type.print.subheading.size).toBe(12)
    expect(proposal.design.type.print.body).toEqual({ size: 10.5, leading: 1.2 })
    expect(proposal.design.type.print.footer.size).toBe(7.5)
    expect(proposal.design.page).toEqual({ size: 'A4', margin: { top: 40, side: 22.5, bottom: 25 } })

    expect(sourceOf(proposal, 'color.accent')).toEqual({ slot: 'color.accent', value: '#1f4e8c', source: 'Briefpapier.docx › word/theme/theme1.xml › accent1' })
    expect(proposal.design.color.accentSoft.value).toBe('#e9edf4')
    expect(sourceOf(proposal, 'color.accentSoft')?.source).toBe('Briefpapier.docx › word/theme/theme1.xml › accent1, mixed onto paper')
    expect(sourceOf(proposal, 'type.print.heading.size')?.source).toBe('Briefpapier.docx › word/styles.xml › heading 1')
    expect(sourceOf(proposal, 'color.muted')).toMatchObject({ source: null })
    expect(sourceOf(proposal, 'type.print.figure.size')).toMatchObject({ source: null, value: 20 })
    expect(proposal.lifted).toEqual([])

    expect(proposal.faces).toEqual([
      { slot: 'heading', family: 'Source Code Pro', source: 'Briefpapier.docx › word/theme/theme1.xml › majorFont', files: ['fonts/SourceCodePro-400.ttf'] },
      { slot: 'body', family: 'Corporate Text', source: 'Briefpapier.docx › word/theme/theme1.xml › minorFont', files: [] },
    ])
    const face = proposal.files.find((file) => file.kind === 'font')
    expect(face).toMatchObject({ path: 'fonts/SourceCodePro-400.ttf', family: 'Source Code Pro', weight: 400, embedding: 'installable' })
    expect(Buffer.from(face?.contentBase64 ?? '', 'base64')).toEqual(await readFile(join(FONTS, 'SourceCodePro-Regular.ttf')))
    const logo = proposal.files.find((file) => file.kind === 'logo')
    expect(logo).toMatchObject({ path: 'assets/logo.svg', slot: 'assets.logo' })
    expect(Buffer.from(logo?.contentBase64 ?? '', 'base64').toString('utf8')).toBe(LOGO)
    const template = proposal.files.find((file) => file.kind === 'template')
    expect(template).toMatchObject({ path: 'templates/report.dotx', slot: 'templates.docx' })
    const types = unzipSync(new Uint8Array(Buffer.from(template?.contentBase64 ?? '', 'base64')))['[Content_Types].xml']
    expect(Buffer.from(types).toString('utf8')).toContain('wordprocessingml.template.main+xml')
    expect(proposal.readme).toContain('The office sets its running text in Corporate Text')

    await savedUnchanged(proposal)
  })

  it('reads a slide template’s master sizes and passes over Office’s own fonts', async () => {
    const face = new Uint8Array(await readFile(join(FONTS, 'SourceCodePro-Regular.ttf')))
    const proposal = await imported([asFile('Präsentation.potx', deckTemplate(face))])
    expect(proposal.design.type.slide).toMatchObject({ title: 30, body: 18, cover: 36 })
    expect(sourceOf(proposal, 'type.slide.title')?.source).toBe('Präsentation.potx › ppt/slideMasters/slideMaster1.xml › titleStyle')
    expect(proposal.design.color.accent.value).toBe('#7a1f3d')
    expect(proposal.design.name).toBe('Präsentation')
    expect(proposal.faces).toEqual([])
    expect(proposal.notes.join('\n')).toContain("keeps Office's own fonts")
    expect(proposal.files.find((file) => file.kind === 'template')).toMatchObject({ path: 'templates/deck.potx', slot: 'templates.pptx' })
    expect(proposal.files.find((file) => file.kind === 'font')).toMatchObject({ path: 'fonts/SourceCodePro-400.ttf', family: 'Source Code Pro' })
    await savedUnchanged(proposal)
  })

  it('reads a past PDF’s embedded face, text colours, sizes and page', async () => {
    const face = new Uint8Array(await readFile(join(FONTS, 'SourceCodePro-Regular.ttf')))
    const proposal = await imported([asFile('Studie 2025.pdf', pastPdf(face))])
    expect(proposal.design.color.text.value).toBe('#333333')
    expect(proposal.design.color.accent.value).toBe('#1f4e8c')
    expect(proposal.design.type.print.body.size).toBe(10)
    expect(proposal.design.type.print.title.size).toBe(24)
    expect(proposal.design.page.size).toBe('A4')
    expect(sourceOf(proposal, 'color.text')?.source).toBe('Studie 2025.pdf › the colour most text is set in')
    expect(proposal.faces.map((entry) => [entry.slot, entry.family])).toEqual([
      ['body', 'Source Code Pro'],
      ['heading', 'Source Code Pro'],
    ])
    expect(proposal.faces[0].source).toContain('(embedded)')
    await savedUnchanged(proposal)
  })

  it('takes the Office file over the PDF where both say a slot', async () => {
    const face = new Uint8Array(await readFile(join(FONTS, 'SourceCodePro-Regular.ttf')))
    const proposal = await imported([asFile('Studie.pdf', pastPdf(face)), asFile('Briefpapier.docx', await letterhead())])
    expect(sourceOf(proposal, 'color.text')?.source).toBe('Briefpapier.docx › word/theme/theme1.xml › dk2')
    expect(proposal.design.type.print.title.size).toBe(26)
    await savedUnchanged(proposal)
  })

  it('keeps a light brand colour as the accent and lifts a series colour too light for a bar', async () => {
    const pale = { ...OFFICE_BLUE, accent1: 'FFD54F', accent2: 'A0E0FF' }
    const proposal = await imported([asFile('Briefpapier hell.docx', await letterhead(pale))])
    expect(proposal.design.color.accent.value).toBe('#ffd54f')
    expect(proposal.lifted.map(({ slot }) => slot)).not.toContain('color.accent')
    expect(proposal.lifted).toContainEqual(expect.objectContaining({ slot: 'color.series.0', from: '#a0e0ff' }))
    await savedUnchanged(proposal)
  })

  it('reads a letterhead the office keeps as a document, beside a sent PDF, and records its download', async () => {
    const face = new Uint8Array(await readFile(join(FONTS, 'SourceCodePro-Regular.ttf')))
    const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    const letterheadDocument = kept(await letterhead(), { filename: 'briefpapier_v3.docx', displayName: 'Briefpapier', contentType: DOCX })
    const proposal = await imported([asFile('Studie.pdf', pastPdf(face)), letterheadDocument])
    expect(sourceOf(proposal, 'color.text')?.source).toBe('Briefpapier.docx › word/theme/theme1.xml › dk2')
    expect(proposal.design.color.accent.value).toBe('#1f4e8c')
    expect(proposal.files.find((file) => file.kind === 'template')).toMatchObject({ path: 'templates/report.dotx', slot: 'templates.docx' })
    expect(recordDocumentAccess).toHaveBeenCalledTimes(1)
    expect(recordDocumentAccess).toHaveBeenCalledWith(
      expect.objectContaining({ userId: member.userId, organizationId: member.organizationId }),
      expect.objectContaining({ id: letterheadDocument.documentId }),
      'download',
    )
    await savedUnchanged(proposal)
  })

  it('takes the logo, face and template of a stored document into the saved system by name, no bytes sent or answered', async () => {
    const document = kept(await letterhead(), { filename: 'Briefpapier.docx' })
    const proposal = await imported([document])
    expect(proposal.files.map((file) => [file.path, file.documentId, file.contentBase64])).toEqual(
      expect.arrayContaining(['assets/logo.svg', 'fonts/SourceCodePro-400.ttf', 'templates/report.dotx'].map((path) => [path, document.documentId, null])),
    )
    const design = structuredClone(proposal.design) as unknown as { assets: Record<string, string>; templates: Record<string, string> }
    design.assets.logo = 'assets/logo.svg'
    design.templates.docx = 'templates/report.dotx'
    const fromDocuments = ['assets/logo.svg', 'templates/report.dotx'].map((path) => ({ ...document, path }))

    const without = await call('design-system-check', { body: { design } }, member)
    expect(without.body).toMatchObject({ accepted: false })
    expect((await call('design-system-check', { body: { design, fromDocuments } }, member)).body).toMatchObject({ accepted: true, problems: [] })

    const created = await call('design-system-create', { body: { design, fromDocuments } })
    expect(created.status).toBe(201)
    const source = tables.sources.at(-1) as ReadonlyMap<string, Uint8Array>
    expect(Buffer.from(source.get('assets/logo.svg') as Uint8Array).toString('utf8')).toBe(LOGO)
    expect(source.has('templates/report.dotx')).toBe(true)
  })

  it('answers the logo of a stored document before a save takes it, and only to who may see the document', async () => {
    const document = kept(await letterhead(), { filename: 'Briefpapier.docx' })
    const read = (documentId: string) => call('design-system-get', { params: { id: 'platform-default' }, query: { path: 'assets/logo.svg', documentId } }, member)
    const answered = await read(document.documentId)
    expect(answered.status).toBe(200)
    const unseen = kept(await letterhead(), { filename: 'Briefpapier.docx', projectId: 'proj-other' })
    expect((await read(unseen.documentId)).status).toBe(404)
    expect(tables.rows.size).toBe(0)
  })

  it('refuses a file the document does not hold, and a document the caller may not see, saving nothing', async () => {
    const document = kept(await letterhead(), { filename: 'Briefpapier.docx' })
    const { design } = await imported([document])
    const missing = await call('design-system-create', { body: { design, fromDocuments: [{ ...document, path: 'assets/other.svg' }] } })
    expect(missing.status).toBe(422)
    expect(JSON.stringify(missing.body)).toContain('Briefpapier.docx holds no assets/other.svg; it holds')
    const unseen = kept(await letterhead(), { filename: 'Briefpapier.docx', projectId: 'proj-other' })
    const refused = await call('design-system-create', { body: { design, fromDocuments: [{ ...unseen, path: 'assets/logo.svg' }] } })
    expect(refused.status).toBe(404)
    expect(tables.rows.size).toBe(0)
  })

  it('answers a document the caller may not see as one that does not exist, and reads and records nothing', async () => {
    const pdf = asFile('Studie.pdf', pastPdf(new Uint8Array(await readFile(join(FONTS, 'SourceCodePro-Regular.ttf')))))
    const answered = async (entry: { documentId: string }) => {
      const response = await call('design-system-import', { body: { files: [pdf, entry] } }, member)
      const { requestId: _requestId, ...body } = response.body as Record<string, unknown>
      return { status: response.status, body }
    }
    const nowhere = await answered({ documentId: randomUUID() })
    expect(nowhere.status).toBe(404)
    const unseen = [
      kept(await letterhead(), { filename: 'Briefpapier.docx', projectId: 'proj-other' }),
      kept(await letterhead(), { filename: 'Briefpapier.docx', folderId: HR_FOLDER }),
      kept(await letterhead(), { filename: 'Briefpapier.docx', organizationId: 'org-2' }),
    ]
    for (const document of unseen) expect(await answered(document)).toEqual(nowhere)
    expect(files.bytes).not.toHaveBeenCalled()
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('refuses a file it does not read, and saves nothing for a member', async () => {
    const refused = await call('design-system-import', { body: { files: [asFile('logo.png', new Uint8Array([1, 2, 3]))] } }, member)
    expect(refused.status).toBe(400)
    expect(JSON.stringify(refused.body)).toContain('logo.png')
    await imported([asFile('Briefpapier.docx', await letterhead())])
    expect(tables.rows.size).toBe(0)
  })
})
