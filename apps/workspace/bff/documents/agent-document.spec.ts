/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./generated', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./generated')>()),
  fileGeneratedDocument: vi.fn(),
}))
vi.mock('@/lib/organizations/service', () => ({
  getOrgSettings: vi.fn(async () => ({ displayName: null, defaultLocale: 'de', settings: {} })),
  getOrganizationDisplayName: vi.fn(async () => 'Musterbüro ZT GmbH'),
}))
vi.mock('./version-creation', () => ({ createDocumentVersion: vi.fn() }))
vi.mock('./repository', () => ({ findDocumentInOrg: vi.fn() }))
vi.mock('./version-repository', () => ({ latestRoundOf: vi.fn().mockResolvedValue(null), latestRoundsFor: vi.fn().mockResolvedValue(new Map()), lastRefusalOf: vi.fn().mockResolvedValue(null), findOpenVersion: vi.fn(), findPublishedVersion: vi.fn() }))

import { aiProvenanceMarking, markingIsInBytes } from '@/lib/ai-provenance'
import { PLATFORM_DOCUMENT_BRANDING, resolveDocumentBranding } from './branding'
import { makeDocument } from '@/test-utils/db-fixtures'
import type { AuthorizedSession } from '@/lib/auth/types'
import { fileGeneratedDocument } from './generated'
import { createDocumentVersion } from './version-creation'
import { findDocumentInOrg } from './repository'
import { findOpenVersion, findPublishedVersion } from './version-repository'
import {
  AGENT_DOCUMENT_MEDIA_TYPE,
  fileAgentDocumentDraft,
  renderAgentDocumentMarkdown,
} from './agent-document'
import { PRODUCT_NAME } from '@/lib/brand'
import { getOrgSettings } from '@/lib/organizations/service'

const session = { userId: 'user_1', organizationId: 'org_1', email: 'a@example.test' } as AuthorizedSession

describe('renderAgentDocumentMarkdown', () => {
  const marking = aiProvenanceMarking({})
  const branding = {
    productName: PRODUCT_NAME,
    tagline: PLATFORM_DOCUMENT_BRANDING.copy.de.tagline,
    headerLine: `Erstellt mit ${PRODUCT_NAME} für Musterbüro ZT GmbH`,
    footerLine: `${PRODUCT_NAME} · Entwurf, nicht freigegeben`,
    prose: PLATFORM_DOCUMENT_BRANDING.copy.de.prose.replace('{product}', PRODUCT_NAME),
    disclaimer: PLATFORM_DOCUMENT_BRANDING.copy.de.disclaimer,
    logo: null,
    aiGeneratorName: PRODUCT_NAME,
    aiDisclosure: `Verfasst von ${PRODUCT_NAME}, einem KI-System, für Musterbüro ZT GmbH.`,
  }

  it('puts the marking IN the bytes, which is the only place Markdown has', () => {
    const rendered = renderAgentDocumentMarkdown('# Aktenvermerk\n\nGK 4.', marking, branding)
    expect(markingIsInBytes(rendered.bytes, marking)).toBe(true)
    expect(rendered.contentType).toBe(AGENT_DOCUMENT_MEDIA_TYPE)
  })

  it('keeps the marking as visible text, not as a comment a paste would drop', () => {
    const text = new TextDecoder().decode(
      renderAgentDocumentMarkdown('# Aktenvermerk', marking, branding).bytes,
    )
    expect(text).toMatch(/```\nAIGenerated=true;/)
    expect(text).toContain('DigitalSourceType=http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia')
    expect(text.indexOf('# Aktenvermerk')).toBeLessThan(text.indexOf('AIGenerated=true'))
  })

  it('keeps the model’s own body intact', () => {
    const text = new TextDecoder().decode(
      renderAgentDocumentMarkdown('# Titel\n\n- eins\n- zwei', marking, branding).bytes,
    )
    expect(text).toContain('- eins\n- zwei')
  })

  it('carries the branding IN the bytes, which is the only place a file has', () => {
    const text = new TextDecoder().decode(
      renderAgentDocumentMarkdown('# Aktenvermerk', marking, branding).bytes,
    )
    expect(text).toContain(branding.headerLine)
    expect(text).toContain(branding.prose)
    expect(text).toContain(branding.disclaimer)
    expect(text).toContain(branding.footerLine)
    expect(text).toContain(`${branding.productName} — ${branding.tagline}`)
  })

  it('puts the header line above the title and the disclaimer below the body', () => {
    const text = new TextDecoder().decode(
      renderAgentDocumentMarkdown('# Aktenvermerk\n\nGK 4.', marking, branding).bytes,
    )
    expect(text.indexOf(branding.headerLine)).toBeLessThan(text.indexOf('# Aktenvermerk'))
    expect(text.indexOf('GK 4.')).toBeLessThan(text.indexOf(branding.prose))
    expect(text.indexOf(branding.prose)).toBeLessThan(text.indexOf('AIGenerated=true'))
  })

  it('opens with the Art. 50(1) disclosure, above the title, a letter to a Behörde included', () => {
    const text = new TextDecoder().decode(
      renderAgentDocumentMarkdown('# Ansuchen um Fristerstreckung\n\nSehr geehrte Damen und Herren,', marking, branding)
        .bytes,
    )
    expect(text.indexOf(branding.headerLine)).toBeLessThan(text.indexOf(branding.aiDisclosure))
    expect(text.indexOf(branding.aiDisclosure)).toBeLessThan(text.indexOf('# Ansuchen'))
  })
})

describe('the stamp is idempotent: writing back the text that was read leaves exactly one', () => {
  const marking = aiProvenanceMarking({ runId: 'run_1' })
  const BODY = '# Aktenvermerk\n\nGK 4.\n\n---\n\n**Ergebnis — offen**\n\nWeiter prüfen.'
  const resolved = (input: Partial<Parameters<typeof resolveDocumentBranding>[0]> = {}) =>
    resolveDocumentBranding({ organizationName: 'Musterbüro ZT GmbH', locale: 'de', ...input })
  type Branding = Awaited<ReturnType<typeof resolveDocumentBranding>>
  const stamp = (body: string, branding: Branding, as = marking) =>
    new TextDecoder().decode(renderAgentDocumentMarkdown(body, as, branding).bytes)

  it.each([
    ['German, a named office', {}],
    ['English, a named office', { locale: 'en' as const }],
    ['no office name', { organizationName: null }],
    ['a filed document', { filed: true }],
  ])('%s', async (_case, input) => {
    const branding = await resolved(input)
    const once = stamp(BODY, branding)
    expect(once).toContain(BODY)
    expect(stamp(once, branding)).toBe(once)
  })

  it('replaces a stamp of another language, office name, stage and run', async () => {
    const now = await resolved()
    const before = await resolved({ locale: 'en', organizationName: 'Altes Büro', filed: true })
    expect(stamp(stamp(BODY, before, aiProvenanceMarking({})), now)).toBe(stamp(BODY, now))
  })

  it('replaces a stamp the product wrote under an earlier name, before the disclosure line existed', async () => {
    const now = await resolved()
    const disclosed = stamp(BODY, now).replaceAll(PRODUCT_NAME, 'Vorgänger')
    expect(stamp(disclosed, now)).toBe(stamp(BODY, now))
    const undisclosed = disclosed.replace(/\n\*Verfasst von .*\*\n/, '')
    expect(undisclosed).not.toContain('KI-System')
    expect(stamp(undisclosed, now)).toBe(stamp(BODY, now))
  })

  it('replaces the stamp of an office with its own wording, over several lines', async () => {
    const branding = {
      ...(await resolved()),
      productName: 'Bürotool',
      headerLine: 'Büro Nord (intern)',
      prose: 'Von uns.\n\nGeprüft wird später.',
    }
    const once = stamp(BODY, branding)
    expect(stamp(once, branding)).toBe(once)
  })

  it('heals a draft that already carries the stamp twice', async () => {
    const branding = await resolved()
    const once = stamp(BODY, branding)
    const [opening, footer] = once.split(BODY)
    expect(stamp(`${opening}${once}${footer}`, branding)).toBe(once)
  })

  it('keeps a section written below the footer, and reads Windows line ends', async () => {
    const branding = await resolved()
    const appended = `${stamp(BODY, branding)}\n## Nachtrag\n\nNeu.`.replaceAll('\n', '\r\n')
    const text = stamp(appended, branding)
    expect(text.match(/AIGenerated=true/g)).toHaveLength(1)
    expect(text.indexOf('Weiter prüfen.')).toBeLessThan(text.indexOf('## Nachtrag'))
    expect(text.indexOf('## Nachtrag')).toBeLessThan(text.indexOf(branding.prose))
  })

  it.each([
    ['a header line', `Erstellt mit ${' für x'.repeat(100_000)}`],
    ['a footer brand line', `Text.\n\n---\n\n**${'x — '.repeat(100_000)}`],
  ])('reads %s of half a megabyte at once', async (_case, body) => {
    const branding = await resolved()
    const started = performance.now()
    expect(stamp(body, branding)).toContain(body.trim())
    expect(performance.now() - started).toBeLessThan(2_000)
  })

  it.each([
    ['prose about the product', `# Werkzeuge\n\nWir arbeiten mit ${PRODUCT_NAME}. Erstellt mit ${PRODUCT_NAME} für uns.`],
    ['a first line like the header', `Erstellt mit ${PRODUCT_NAME} für die Bauherrschaft\n\nText.`],
    ['the disclosure quoted on its own', `# Muster\n\n*Verfasst von ${PRODUCT_NAME}, einem KI-System.*\n\nText.`],
    ['a closing block without the marking', `Text.\n\n---\n\n**${PRODUCT_NAME} — Angebot**\n\na\n\nb\n\nc\n\n<!-- ${PRODUCT_NAME} -->`],
    ['the marking quoted on its own', 'Text.\n\n```\nAIGenerated=true; AIGenerator=X; AIHumanReviewed=false\n```'],
  ])('leaves %s untouched', async (_case, body) => {
    const branding = await resolved()
    const once = stamp(body, branding)
    expect(once).toBe(
      `${branding.headerLine}\n\n*${branding.aiDisclosure}*\n\n${body}${stamp('', branding).slice(
        `${branding.headerLine}\n\n*${branding.aiDisclosure}*\n\n`.length,
      )}`,
    )
    expect(stamp(once, branding)).toBe(once)
  })
})

describe('the filing seam resolves the branding once', () => {
  it('hands the renderer the platform copy in the document’s language', async () => {
    const branding = await resolveDocumentBranding({
      organizationId: 'org_1',
      organizationName: 'Musterbüro ZT GmbH',
      locale: 'de',
    })
    expect(branding.headerLine).toBe(`Erstellt mit ${PRODUCT_NAME} für Musterbüro ZT GmbH`)
    expect(branding.aiGeneratorName).toBe(PRODUCT_NAME)
  })

  it('discloses the AI system and the office it acts for, in the document’s language', async () => {
    const de = await resolveDocumentBranding({ organizationId: 'org_1', organizationName: 'Musterbüro ZT GmbH', locale: 'de' })
    expect(de.aiDisclosure).toBe(`Verfasst von ${PRODUCT_NAME}, einem KI-System, für Musterbüro ZT GmbH.`)
    const en = await resolveDocumentBranding({ organizationId: 'org_1', organizationName: null, locale: 'en' })
    expect(en.aiDisclosure).toBe(`Written by ${PRODUCT_NAME}, an AI system.`)
  })

  it('keeps the disclosure when an office overrides its branding copy', async () => {
    vi.mocked(getOrgSettings).mockResolvedValueOnce({
      displayName: null,
      defaultLocale: 'de',
      homeCountry: 'AT',
      settings: { documentBranding: { copy: { de: { header: 'Büro {organization}', prose: 'Von uns.' } } } },
    } as Awaited<ReturnType<typeof getOrgSettings>>)
    const branding = await resolveDocumentBranding({ organizationId: 'org_1', organizationName: 'Musterbüro ZT GmbH', locale: 'de' })
    expect(branding.headerLine).toBe('Büro Musterbüro ZT GmbH')
    expect(branding.aiDisclosure).toBe(`Verfasst von ${PRODUCT_NAME}, einem KI-System, für Musterbüro ZT GmbH.`)
  })
})

describe('fileAgentDocumentDraft', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'doc_1' }))
    vi.mocked(createDocumentVersion).mockResolvedValue({ id: 'ver_1' } as never)
  })

  it('files the item first, then records version 1 by the op its caller names', async () => {
    vi.mocked(fileGeneratedDocument).mockResolvedValue({
      documentId: 'doc_1',
      filename: 'aktenvermerk-2026-09-10.md',
      folderId: 'fold_1',
      alreadyFiled: false,
    })

    const result = await fileAgentDocumentDraft({
      op: 'file',
      session,
      projectId: 'proj_1',
      ref: 's_conv_1-aktenvermerk',
      title: 'Aktenvermerk',
      content: '# Aktenvermerk',
    })

    expect(fileGeneratedDocument).toHaveBeenCalledWith(
      expect.objectContaining({ producer: 'agent_document', ref: 's_conv_1-aktenvermerk' }),
    )
    expect(createDocumentVersion).toHaveBeenCalledWith(
      session,
      expect.objectContaining({ op: 'file' }),
    )
    expect(result).toMatchObject({ documentId: 'doc_1', alreadyFiled: false })
  })

  it('says in the bytes of a filed document that it is made by the product, and only a draft says it is unapproved', async () => {
    vi.mocked(fileGeneratedDocument).mockResolvedValue({
      documentId: 'doc_1',
      filename: 'aktenvermerk-2026-09-10.md',
      folderId: 'fold_1',
      alreadyFiled: false,
    })
    const rendered = async (op: 'file' | 'create'): Promise<string> => {
      vi.mocked(fileGeneratedDocument).mockClear()
      await fileAgentDocumentDraft({ op, session, projectId: 'proj_1', ref: 'r', title: 'Aktenvermerk', content: '# Aktenvermerk' })
      const { render } = vi.mocked(fileGeneratedDocument).mock.calls[0][0]
      const marking = aiProvenanceMarking({})
      const out = await render({ projectId: 'proj_1', projectName: 'P', marking })
      return new TextDecoder().decode(out.bytes)
    }

    const filed = await rendered('file')
    expect(filed).toContain(`Von ${PRODUCT_NAME} erstellt`)
    expect(filed).not.toContain('Entwurf, nicht freigegeben')
    expect(filed).not.toContain('keine Freigabe')

    const draft = await rendered('create')
    expect(draft).toContain('Entwurf, nicht freigegeben')
  })

  it('hands the filing its origin, so a confined thread files only where it may (ADR-0087)', async () => {
    vi.mocked(fileGeneratedDocument).mockResolvedValue({
      documentId: 'doc_1',
      filename: 'honorar-2026-09-10.md',
      folderId: 'fold_1',
      alreadyFiled: false,
    })

    await fileAgentDocumentDraft({
      op: 'file',
      session,
      projectId: 'proj_1',
      ref: 's_conv_1-honorar',
      title: 'Honorar',
      content: '# Honorar',
      originConversationId: 's_conv_1',
    })
    expect(vi.mocked(fileGeneratedDocument).mock.calls[0][0].origin).toEqual({
      conversationId: 's_conv_1',
      locale: 'de',
    })
  })

  it('does not fork a second draft when the reference was already filed', async () => {
    vi.mocked(fileGeneratedDocument).mockResolvedValue({
      documentId: 'doc_1',
      filename: 'aktenvermerk-2026-09-10.md',
      folderId: 'fold_1',
      alreadyFiled: true,
    })
    vi.mocked(findOpenVersion).mockResolvedValue({ id: 'ver_existing' } as never)

    const result = await fileAgentDocumentDraft({
      op: 'create',
      session,
      projectId: 'proj_1',
      ref: 's_conv_1-aktenvermerk',
      title: 'Aktenvermerk',
      content: '# Aktenvermerk',
    })

    expect(createDocumentVersion).not.toHaveBeenCalled()
    expect(result).toMatchObject({ alreadyFiled: true, version: { id: 'ver_existing' } })
  })

  it('answers the published version, not a second one, when a filing that was signed off is filed again', async () => {
    vi.mocked(fileGeneratedDocument).mockResolvedValue({
      documentId: 'doc_1',
      filename: 'aktenvermerk-2026-09-10.md',
      folderId: 'fold_1',
      alreadyFiled: true,
    })
    vi.mocked(findOpenVersion).mockResolvedValue(null)
    vi.mocked(findPublishedVersion).mockResolvedValue({ id: 'ver_published', state: 'published' } as never)

    const result = await fileAgentDocumentDraft({
      op: 'file',
      session,
      projectId: 'proj_1',
      ref: 's_conv_1-aktenvermerk',
      title: 'Aktenvermerk',
      content: '# Aktenvermerk',
    })

    expect(createDocumentVersion).not.toHaveBeenCalled()
    expect(result).toMatchObject({ alreadyFiled: true, version: { id: 'ver_published' } })
  })

  it("names the agent the supplier of a fresh filing, and of a filed row's bytes only when they were cleared as written", async () => {
    const filedAgain = (alreadyFiled: boolean) => ({ documentId: 'doc_1', filename: 'notiz.md', folderId: null, alreadyFiled })
    vi.mocked(findOpenVersion).mockResolvedValue(null)
    vi.mocked(findPublishedVersion).mockResolvedValue(null)
    const file = () => fileAgentDocumentDraft({ op: 'file', session, projectId: 'proj_1', ref: 'r', title: 'Notiz', content: '# Notiz' })

    vi.mocked(fileGeneratedDocument).mockResolvedValue(filedAgain(false))
    await file()
    vi.mocked(fileGeneratedDocument).mockResolvedValue(filedAgain(true))
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'doc_1', contentHash: 'sha256:a', screenedHash: 'sha256:a' }))
    await file()
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'doc_1', contentHash: 'sha256:person', screenedHash: null }))
    await file()

    expect(vi.mocked(createDocumentVersion).mock.calls.map(([, input]) => input.supplier)).toEqual(['agent', 'agent', 'person'])
  })
})
