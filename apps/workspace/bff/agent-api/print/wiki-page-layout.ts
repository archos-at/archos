import { fencedBlock } from '@/lib/text/code-fence'
import { isRecord } from '../json-record'
import { isEmpty, oneLine, type Row } from './cell'
import { at, type Chosen, column, dayColumn, list, titled } from './layout'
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

const SOURCE_COLUMNS = [
  column('title'),
  column('standing'),
  column('page'),
  column('clause'),
  column('quote'),
  column('document', ['documentId', 'fileName']),
  column('published at', 'publicUrl'),
]

export const citedSources = list('sources', 'sources the page cites', SOURCE_COLUMNS)

const NAMELESS = 'What has no name stood in the text without one: look its `source` up there and write the name in.'

const WHAT_TO_DO: readonly (readonly [kinds: readonly unknown[], hint: (id: string) => string])[] = [
  [['page'], (id) => `A page under it can follow: fetch it, add it with \`parentId: ${id}\`, then replace its address in this page’s text with the new \`href\` (\`edits\` with \`replaceAll\`).`],
  [['file', 'embed', 'transcript'], () => 'Files, embeds and transcripts do not travel with text. A file’s place waits on the page as `::file[Name]`: upload one you can read there beside the page, then put `::file[Name]{href="…"}` there, or for a picture `![Name](/api/documents/<its documentId>/file)`. Tell the person which are still missing; they drop them onto their places.'],
  [['person', 'property'], () => 'These hold only references of the other tool, such as a person’s id: look the names up there and add them, or tell the person.'],
  [['icon', 'style'], () => 'A page here has emoji for icons, no colours and no underlining: name what is missing to the person in one line.'],
  [['folder', 'database'], () => 'A folder or database stays a link to where it is.'],
]

export function whatStayedBehind(body: Row): string[] {
  const left = recordsIn(body.leftOut)
  const kinds = left.map(({ kind }) => kind)
  const page = isRecord(body.page) ? body.page : body.saved
  const hints = WHAT_TO_DO.flatMap(([named, hint]) => (kinds.some((kind) => named.includes(kind)) ? [hint(String(at(page, 'id')))] : []))
  return left.some(({ name }) => name === '') ? [...hints, NAMELESS] : hints
}

const HELD = 'What you wrote is on the page, but the office’s upload screening holds it back from search and answers: tell the person; the page says what to take out.'

export function whenSearchUsesIt(body: Row): string[] {
  const page = isRecord(body.page) ? body.page : body.saved
  if (at(page, 'standing') !== 'agent_edit') return []
  return isEmpty(at(page, 'held')) ? ['What you wrote is on the page now. Search and answers use it after about two minutes.'] : [HELD]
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
    facts: [
      isEmpty(refusal) ? 'It may be edited.' : `It cannot be edited now: ${oneLine(String(refusal))}.`,
      ...(isRecord(view.agentEdit) ? ['Its newest text was written by the agent, no person has edited it since: never a source for a normative value.'] : []),
    ],
    notes: text.trim() === '' ? ['The page is still empty.'] : [],
    sections: [
      ...(text.trim() === '' ? [] : [{ lead: 'Its text, exactly, between the fences:', blocks: [fencedBlock(text, 'markdown')] }]),
      ...(related.length > 0 ? [titled(related, RELATED_PAGE_COLUMNS, 'Pages around it')] : []),
    ],
  }
}
