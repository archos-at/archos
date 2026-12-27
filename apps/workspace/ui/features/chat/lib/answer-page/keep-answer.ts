import { openLinkedDocument } from '@/features/documents/open-linked'
import { hrefAtPassage, hrefOfDocument, shelfOfPage } from '@/features/documents/pages/lib/page-place'
import type { PageRefusal } from '@/features/documents/pages/lib/page-refusal'
import { appendToPage, createPageWith, isPageGone } from '@/features/documents/pages/lib/page-writing'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { KeptOnPage } from '../../stores/kept-answers-store'
import { answerAsPage, answerAsSection, type KeptAnswer } from './answer-page'

export type Kept = { ok: true; page: KeptOnPage } | { ok: false; refusal: PageRefusal | null; title: string }

/** Makes a page of an answer where its chat belongs: in the project's files, else in the person's own. */
export async function saveAnswerAsPage(answer: KeptAnswer): Promise<Kept> {
  const { projectId } = answer.place
  const { title, markdown } = await answerAsPage(answer)
  const made = await createPageWith({ ...shelfOfPage({ scope: projectId ? 'project' : 'personal', projectId }), title, folderId: null, markdown })
  if (!made.ok) return { ...made, title }
  notifyDocumentsChanged()
  const { page } = made
  return { ok: true, page: { id: page.id, title: page.title, href: hrefOfDocument(page, page.id) } }
}

/** Adds an answer at the end of a page. The page that comes back opens at what was added. */
export async function addAnswerToPage(answer: KeptAnswer, { id, title, href }: KeptOnPage): Promise<Kept> {
  const section = await answerAsSection(answer)
  const added = await appendToPage(id, section.markdown)
  if (!added.ok) return { ...added, title }
  notifyDocumentsChanged()
  return { ok: true, page: { id, title, href: hrefAtPassage(href, { highlight: section.title }) } }
}

export type Opened = 'beside' | 'elsewhere' | 'gone'

/** Opens a page beside the chat; `elsewhere` when it has to be opened at its own address. */
export async function openKeptPage({ id, href }: KeptOnPage): Promise<Opened> {
  if (await openLinkedDocument(href)) return 'beside'
  return (await isPageGone(id)) ? 'gone' : 'elsewhere'
}
