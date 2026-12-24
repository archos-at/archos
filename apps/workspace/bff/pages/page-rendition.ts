import 'server-only'
import { createHash } from 'node:crypto'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { getLocale, getTranslations } from '@/i18n/server'
import { listIssues } from '@/lib/annotations/project-marks'
import { issueListQuerySchema } from '@/lib/annotations/project-types'
import { isApiError } from '@/lib/api/api-error'
import type { AuthorizedSession } from '@/lib/auth/types'
import { refuseLicensedFileForAgent } from '@/lib/base-knowledge/door-guard'
import { officePdf } from '@/lib/conversations/draft-rendition'
import { readsAsFileName } from '@/lib/documents/display-name'
import { draftWriter } from '@/lib/documents/draft-writer'
import { storedPagePicture } from '@/lib/documents/page-picture'
import { readVersionContent } from '@/lib/documents/version-content'
import { jpegSize } from '@/lib/files/picture-size'
import { formatCalendarDay } from '@/lib/format'
import { citationKey, citationsIn } from '@/lib/text/page-citations'
import { inPool } from '@/lib/utils/in-pool'
import type { SourceOnPaper } from './paper/cited'
import { openPointsOn, pageOnPaper, picturesOn, type NamedDocument, type OpenPoint, type PageOnPaper } from './paper/paper'
import type { Picture } from './paper/parts'
import { citedPlace } from './cited-place'
import { sourcesNamed } from './cited-sources'
import { documentsNamedIn } from './page-text'
import type { PageRef } from './page-wire'
import { maskedForAgent } from './screening'
import { readWikiPage, refsFor, requirePage } from './service'

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const PICTURES_SHOWN = 24
const PICTURE_LONG_SIDE = 1200
const PICTURE_BYTES_SHOWN = 3_500_000
const READS_AT_ONCE = 4
const OPEN_POINTS_SHOWN = 6

interface PageText {
  readonly title: string
  readonly icon: string | null
  readonly markdown: string
  readonly inside: readonly PageRef[]
}

async function textNow(session: AuthorizedSession, documentId: string): Promise<PageText> {
  const { title, icon, markdown, children } = await readWikiPage(session, documentId)
  const named = new Set(documentsNamedIn(markdown))
  return { title, icon, markdown, inside: children.filter(({ id }) => !named.has(id)) }
}

async function textOfVersion(session: AuthorizedSession, documentId: string, versionId: string, forAgent: boolean): Promise<PageText> {
  const { organizationId } = session
  await requirePage(session, documentId)
  if (forAgent) await refuseLicensedFileForAgent(session, documentId)
  const markdown = await readVersionContent(session, documentId, versionId)
  const shown = await refsFor(session, [documentId])
  const { title = '', icon = null } = shown.get(documentId) ?? {}
  return { title, icon, markdown: forAgent ? await maskedForAgent(organizationId, markdown) : markdown, inside: [] }
}

const namedAs = ({ title, icon }: PageRef): NamedDocument => ({ title, icon, isFile: readsAsFileName(title) })

async function unlessRefused<T>(asked: () => Promise<T>): Promise<T | null> {
  try {
    return await asked()
  } catch (error) {
    if (isApiError(error)) return null
    throw error
  }
}

async function embeddedPicture(session: AuthorizedSession, documentId: string, forAgent: boolean): Promise<Picture | null> {
  const bytes = await unlessRefused(async () => {
    if (forAgent) await refuseLicensedFileForAgent(session, documentId)
    return new Uint8Array(await (await storedPagePicture(session, documentId, 1, PICTURE_LONG_SIDE)).arrayBuffer())
  })
  const size = bytes && jpegSize(bytes)
  return bytes && size ? { bytes, ...size } : null
}

async function picturesFor(session: AuthorizedSession, markdown: string, forAgent: boolean): Promise<Map<string, Picture>> {
  const ids = picturesOn(markdown).slice(0, PICTURES_SHOWN)
  const read = await inPool(ids, READS_AT_ONCE, async (id) => [id, await embeddedPicture(session, id, forAgent)] as const)
  let left = PICTURE_BYTES_SHOWN
  return new Map(
    read.flatMap(([id, picture]) => {
      if (!picture || picture.bytes.byteLength > left) return []
      left -= picture.bytes.byteLength
      return [[id, picture] as const]
    })
  )
}

async function openPointsOf(session: AuthorizedSession, projectId: string, dueOn: (day: string) => string): Promise<OpenPoint[] | null> {
  const query = issueListQuerySchema.safeParse({ projectId, limit: OPEN_POINTS_SHOWN })
  if (!query.success) return null
  const open = await unlessRefused(() => listIssues(session, query.data))
  return (
    open &&
    [...open.issues, ...open.marks]
      .slice(0, OPEN_POINTS_SHOWN)
      .map(({ body, assigneeName, dueOn: day }) => ({ text: body, who: assigneeName ?? null, due: day ? dueOn(day) : null }))
  )
}

async function wikiPageOnPaper(session: AuthorizedSession, { title, icon, markdown, inside }: PageText, forAgent: boolean): Promise<PageOnPaper> {
  const [t, locale] = await Promise.all([getTranslations(pagesCopy), getLocale()])
  const dueOn = (day: string): string => t('openPoints.due', { date: formatCalendarDay(day, locale) })
  const citations = citationsIn(markdown)
  const [refs, sources, pictures, openPoints] = await Promise.all([
    refsFor(session, documentsNamedIn(markdown)),
    sourcesNamed(session, citations),
    picturesFor(session, markdown, forAgent),
    inPool(openPointsOn(markdown), READS_AT_ONCE, async (projectId) => [projectId, await openPointsOf(session, projectId, dueOn)] as const),
  ])
  return {
    title,
    icon,
    markdown,
    inside: inside.map(namedAs),
    named: new Map([...refs].map(([id, ref]) => [id, namedAs(ref)])),
    pictures,
    sources: new Map(
      citations.map((citation): [string, SourceOnPaper] => {
        const key = citationKey(citation)
        const { title = citation.label, publicUrl = null } = sources.get(key) ?? {}
        return [key, { title, place: citedPlace(citation, t).join(', '), url: publicUrl }]
      })
    ),
    openPoints: new Map(openPoints),
    words: {
      untitled: t('untitled'),
      file: t('card.file'),
      gone: t('card.gone'),
      awaited: t('awaited.missing'),
      inside: t('inside.title'),
      sources: t('citations.heading'),
      diagram: t('blocks.diagram.name'),
      openPoints: t('openPoints.title'),
      noOpenPoints: t('openPoints.none'),
      openPointsFailed: t('openPoints.failed'),
    },
  }
}

/** The page as people see it, drawn as a PDF: its text now, or that of one version. */
export async function renderWikiPage(session: AuthorizedSession, documentId: string, versionId?: string): Promise<Response> {
  const forAgent = (await draftWriter()).by !== 'person'
  const text = versionId ? await textOfVersion(session, documentId, versionId, forAgent) : await textNow(session, documentId)
  const bytes = pageOnPaper(await wikiPageOnPaper(session, text, forAgent))
  const etag = `"${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}"`
  const pdf = await officePdf(session.organizationId, `page\u0000${documentId}`, { filename: 'page.docx', bytes, contentType: WORD, etag })
  return new Response(Buffer.from(pdf), {
    status: 200,
    headers: {
      'Cache-Control': 'private, no-cache',
      ETag: etag,
      'Content-Type': 'application/pdf',
      'Content-Length': String(pdf.byteLength),
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
