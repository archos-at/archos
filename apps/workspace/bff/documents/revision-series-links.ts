import { printedRevisionCode, type RevisionFacts } from './revision-facts'
import type { CollectionDocument } from './revision-link-names'
import type { NewerRead, RevisionDoubt, RevisionBasis } from './revision-links'

export interface OpenPair {
  newerId: string
  olderId: string
  basis: RevisionBasis
  reason: string
  doubts: readonly RevisionDoubt[]
}

export interface SheetStates {
  newestFirst: string[]
  open: OpenPair[]
}

export interface CollectionRevisions {
  sheetOf: (documentId: string) => SheetStates | null
  sheets: readonly SheetStates[]
  doubtedOf: (documentId: string) => OpenPair[]
  newestOf: (documentId: string) => Array<{ id: string; confirmed: boolean; doubted: boolean }>
  indexOf: (documentId: string) => string | null
  factsOf: (documentId: string) => RevisionFacts | null
}

const MAX_STATES = 100

const worked = new WeakMap<readonly CollectionDocument[], CollectionRevisions>()

/** How the documents of one collection follow each other: by the links people made, else by what was read. Worked out once per listing. */
export function collectionRevisions(documents: readonly CollectionDocument[]): CollectionRevisions {
  const known = worked.get(documents) ?? followEachOther(documents)
  worked.set(documents, known)
  return known
}

function followEachOther(documents: readonly CollectionDocument[]): CollectionRevisions {
  const byId = new Map(documents.map((document) => [document.id, document]))
  const idsByName = new Map<string, string[]>()
  for (const { id, filename } of documents) idsByName.set(filename, [...(idsByName.get(filename) ?? []), id])
  const idOf = (reference: string): string | null => {
    if (byId.has(reference)) return reference
    const named = idsByName.get(reference) ?? []
    return named.length === 1 ? named[0] : null
  }
  const confirmed = new Map<string, string>()
  const read = new Map<string, NewerRead>()
  for (const { id, names } of documents) {
    const linked = names?.supersededBy ? idOf(names.supersededBy) : null
    if (linked && linked !== id) confirmed.set(id, linked)
    const by = names?.newer && !names.supersededBy ? idOf(names.newer.by) : null
    if (names?.newer && by && by !== id) read.set(id, { ...names.newer, by })
  }
  for (const { id, names } of documents) {
    const older = names?.suggestion ? idOf(names.suggestion.of) : null
    if (!names?.suggestion || !older || older === id || read.has(older) || byId.get(older)?.names?.supersededBy) continue
    const { basis, reason } = names.suggestion
    read.set(older, { by: id, basis, reason, doubts: basis === 'title_block' || basis === 'name' ? [] : ['reading'] })
  }

  const next = (id: string): string | null => {
    const linked = confirmed.get(id)
    if (linked) return linked
    const newer = read.get(id)
    return newer && newer.doubts.length === 0 ? newer.by : null
  }
  const older = new Map<string, string[]>()
  for (const id of byId.keys()) {
    const newer = next(id)
    if (newer) older.set(newer, [...(older.get(newer) ?? []), id])
  }

  const sheetByDocument = new Map<string, SheetStates>()
  const sheets: SheetStates[] = []
  const pairOf = (olderId: string, newer: NewerRead): OpenPair => ({
    newerId: newer.by,
    olderId,
    basis: newer.basis,
    reason: newer.reason,
    doubts: newer.doubts,
  })
  const headOf = (id: string): string => {
    const seen = new Set<string>()
    let head = id
    for (let newer = next(head); newer && !seen.has(newer); newer = next(head)) {
      seen.add(newer)
      head = newer
    }
    return head
  }
  for (const id of byId.keys()) {
    if (sheetByDocument.has(id) || (!next(id) && !older.has(id))) continue
    const ids: string[] = []
    let frontier = [headOf(id)]
    while (frontier.length > 0 && ids.length < MAX_STATES) {
      const states = frontier.filter((state) => !ids.includes(state)).slice(0, MAX_STATES - ids.length)
      ids.push(...states)
      frontier = states.flatMap((state) => older.get(state) ?? [])
    }
    const open = ids.flatMap((state) => {
      const newer = confirmed.has(state) ? undefined : read.get(state)
      return newer && newer.doubts.length === 0 ? [pairOf(state, newer)] : []
    })
    const sheet = { newestFirst: ids, open }
    sheets.push(sheet)
    for (const state of ids) sheetByDocument.set(state, sheet)
  }

  const doubted = [...read].filter(([, newer]) => newer.doubts.length > 0).map(([id, newer]) => pairOf(id, newer))

  return {
    sheets,
    sheetOf: (id) => sheetByDocument.get(id) ?? null,
    doubtedOf: (id) =>
      doubted.filter((pair) => pair.olderId === id || pair.newerId === id).sort((a, b) => Number(b.olderId === id) - Number(a.olderId === id)),
    newestOf: (id) => {
      const walked: Array<{ id: string; confirmed: boolean; doubted: boolean }> = []
      const onlyConfirmed = confirmed.has(id)
      const seen = new Set([id])
      let current = id
      while (walked.length < MAX_STATES) {
        const newer = onlyConfirmed ? confirmed.get(current) : next(current)
        if (!newer || seen.has(newer)) break
        seen.add(newer)
        walked.push({ id: newer, confirmed: onlyConfirmed, doubted: false })
        current = newer
      }
      const uncertain = read.get(id)
      if (walked.length === 0 && uncertain) walked.push({ id: uncertain.by, confirmed: false, doubted: true })
      return walked
    },
    indexOf: (id) => printedRevisionCode(byId.get(id)?.facts?.revision),
    factsOf: (id) => byId.get(id)?.facts ?? null,
  }
}
