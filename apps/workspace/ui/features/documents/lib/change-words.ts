import { CLAUSE_JOIN } from '@/lib/format'
import type { RoomPageView, RoomView } from '@/lib/document-rooms/wire'
import type { ChangeView } from '@/lib/drawing-reviews/changes-wire'
import { roomAt } from './plan-rooms'
import type { ChangePage } from './revision-change-list'

const ARROW = ' → '

const roomName = ({ label, name }: Pick<RoomView, 'label' | 'name'>): string | null =>
  label && name && name !== label && !name.startsWith(label) ? `${label} ${name}` : (name ?? label)

/** The read room a change lies in, named as its stamp names it; null where none was read there or it has no name. */
export function placeOf(change: Pick<ChangeView, 'newerBox'>, rooms: readonly RoomView[]): string | null {
  const { x, y, w, h } = change.newerBox
  const room = roomAt(rooms, [x + w / 2, y + h / 2])
  return room ? roomName(room) : null
}

/** A change in words with its place first: „0.05 Bad · 1,20 → 2,30“; words the model wrote already name the thing and stay as written. */
export function changeWords(
  change: Pick<ChangeView, 'area' | 'words' | 'wordsBy' | 'figures' | 'shiftMm'>,
  place: string | null
): string {
  if (change.wordsBy === 'model') return change.words
  const prefix = change.area ? `${change.area}: ` : null
  const own = prefix && change.words.startsWith(prefix) ? change.words.slice(prefix.length) : change.words
  const figures = change.figures
  const valued =
    change.shiftMm === null &&
    !own.includes(ARROW.trim()) &&
    figures.length > 0 &&
    figures.every((figure) => figure.kind === 'changed' && figure.before && figure.after)
      ? figures.map((figure) => `${figure.before}${ARROW}${figure.after}`).join(', ')
      : own
  const where = change.area ?? place
  return where ? `${where}${CLAUSE_JOIN}${valued}` : valued
}

export function placedPages(pages: ChangePage[], rooms: readonly RoomPageView[]): ChangePage[] {
  return pages.map((page) => {
    const read = rooms.find((one) => one.page === page.page)?.rooms ?? []
    return { ...page, changes: page.changes.map((change) => ({ ...change, words: changeWords(change, placeOf(change, read)) })) }
  })
}
