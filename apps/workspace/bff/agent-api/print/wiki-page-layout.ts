import { fencedBlock } from '@/lib/text/code-fence'
import { isRecord } from '../json-record'
import { isEmpty, oneLine, type Row } from './cell'
import { at, type Chosen, column, dayColumn, titled } from './layout'
import { recordsIn } from './table'

const PAGE_COLUMNS = [
  column('id'),
  column('title'),
  column('href'),
  column('standing'),
  dayColumn('edited', 'editedAt'),
  column('edited by', 'editedBy'),
  column('project', 'projectId'),
  column('folder', 'folderId'),
]
const RELATED_PAGE_COLUMNS = [column('relation'), column('title'), column('id'), column('href')]

const WHAT_TO_DO: readonly (readonly [kinds: readonly unknown[], hint: (id: string) => string])[] = [
  [['page'], (id) => `A page under it can follow: fetch it, add it with \`parentId: ${id}\`, then replace its address in this page’s text with the new \`href\` (\`edits\` with \`replaceAll\`).`],
  [['file', 'embed', 'transcript'], () => 'Files, embeds and transcripts do not travel with text: tell the person which ones, so they drop them onto the page.'],
  [['person', 'property'], () => 'These hold only references of the other tool, such as a person’s id: look the names up there and add them, or tell the person.'],
  [['folder', 'database'], () => 'A folder or database stays a link to where it is.'],
]

export function whatStayedBehind(body: Row): string[] {
  const kinds = recordsIn(body.leftOut).map(({ kind }) => kind)
  const page = isRecord(body.page) ? body.page : body.saved
  return WHAT_TO_DO.flatMap(([named, hint]) => (kinds.some((kind) => named.includes(kind)) ? [hint(String(at(page, 'id')))] : []))
}

export const wikiPage: Chosen = (body) => {
  const view = body.page
  if (!isRecord(view)) return null
  const related = [
    ...recordsIn([view.parent]).map((ref) => ({ relation: 'parent', ...ref })),
    ...recordsIn(view.children).map((ref) => ({ relation: 'child', ...ref })),
    ...recordsIn(view.links).map((ref) => ({ relation: 'links to', ...ref })),
    ...recordsIn(view.linkedFrom).map((ref) => ({ relation: 'linked from', ...ref })),
  ]
  const text = typeof view.markdown === 'string' ? view.markdown.replace(/\r?\n$/, '') : ''
  const refusal = at(view.editRefusal, 'message')
  return {
    noun: 'page',
    rows: [Object.fromEntries(PAGE_COLUMNS.flatMap(({ keys }) => keys.map((key) => [key, view[key]])))],
    columns: PAGE_COLUMNS,
    facts: [isEmpty(refusal) ? 'It may be edited.' : `It cannot be edited now: ${oneLine(String(refusal))}.`],
    notes: text.trim() === '' ? ['The page is still empty.'] : [],
    sections: [
      ...(text.trim() === '' ? [] : [{ lead: 'Its text, exactly, between the fences:', blocks: [fencedBlock(text, 'markdown')] }]),
      ...(related.length > 0 ? [titled(related, RELATED_PAGE_COLUMNS, 'Pages around it')] : []),
    ],
  }
}
