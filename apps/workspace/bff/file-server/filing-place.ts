import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { ensureProjectFolderPaths, listProjectFolders, type ProjectFolderRow } from '@/lib/projects/folder-service'
import { folderMatchKey, folderPathRefusal } from '@/lib/projects/folders'
import { documentsSeen } from './in-project'
import { lastKeptIn } from './kept-repository'
import { folded, joined, lastNameOf, parentOf, type MountPlace } from './mount'
import { placeIn, type Mounted } from './reach'
import type { FiledIn, FilingPlace } from './wire'

const COPIES_AT_MOST = 500
const LETTERS_THAT_MEAN_A_FOLDER = 5
const LEADING_NUMBER = /^(\d{1,3})[\s._-]+(?=\S)/

export const TOP_LEVEL: FiledIn = { folderId: null, path: '', isNew: false }

type Folder = Pick<ProjectFolderRow, 'id' | 'parentId' | 'name' | 'path' | 'access'>

const withoutNumber = (name: string): string => name.replace(LEADING_NUMBER, '')

/** The folder a step of the server means: „Pläne“ is „02 Pläne“ where only one of both is numbered and no second one could be meant. */
export function folderNamed<One extends Pick<Folder, 'name'>>(step: string, among: readonly One[]): One | null {
  const key = folderMatchKey(step)
  const exact = among.find(({ name }) => folderMatchKey(name) === key)
  if (exact) return exact
  const stepIsNumbered = withoutNumber(step) !== step
  const alike = among.filter(({ name }) => (withoutNumber(name) !== name) !== stepIsNumbered && folderMatchKey(withoutNumber(name)) === folderMatchKey(withoutNumber(step)))
  return alike.length === 1 ? alike[0] : null
}

const numberOf = (name: string): number => Number(LEADING_NUMBER.exec(name)?.[1] ?? NaN)

export const shareNumber = (one: string, other: string): boolean => numberOf(one) === numberOf(other)

export function shareBeginning(one: string, other: string): boolean {
  const [short, long] = [one, other].map((name) => folderMatchKey(withoutNumber(name))).toSorted((a, b) => a.length - b.length)
  return short.length >= LETTERS_THAT_MEAN_A_FOLDER && long.startsWith(short)
}

/** The one folder that could be meant by a step of the server. What it is called says more than its number: „04_Ausführung“ is „02 Ausführungsplanung“ and not „04 Fotos“. */
export function folderLike<One extends Pick<Folder, 'name'>>(step: string, among: readonly One[]): { folder: One; because: 'name' | 'number' } | null {
  const named = among.filter(({ name }) => shareBeginning(step, name))
  if (named.length > 0) return named.length === 1 ? { folder: named[0], because: 'name' } : null
  const numbered = among.filter(({ name }) => shareNumber(step, name))
  return numbered.length === 1 ? { folder: numbered[0], because: 'number' } : null
}

interface Way {
  base: Folder | null
  missing: string[]
}

export function wayInProject(steps: readonly string[], folders: readonly Folder[], from: Folder | null = null): Way {
  let base = from
  for (const [at, step] of steps.entries()) {
    const next: Folder | null = folderNamed(step, folders.filter(({ parentId }) => (parentId ?? null) === (base?.id ?? null)))
    if (!next) return { base, missing: steps.slice(at) }
    base = next
  }
  return { base, missing: [] }
}

const writable = (folder: Folder | null | undefined): folder is Folder => folder?.access === 'write'
const existing = ({ id, path }: Folder): FiledIn => ({ folderId: id, path, isNew: false })

export interface FilingPlaces {
  look: (place: MountPlace<Mounted>) => Promise<FilingPlace>
  /** The same, with the folders that were missing. */
  open: (place: MountPlace<Mounted>) => Promise<FiledIn>
}

export interface MeantFolder {
  place: MountPlace<Mounted>
  folderId: string | null
}

/** Files of the server go where people already put the copies from the same folder, else into the folder of the project that has its name. */
export function filingPlaces(session: AuthorizedSession, projectId: string, meant?: MeantFolder): FilingPlaces {
  let folders: Promise<ProjectFolderRow[]> | null = null
  let copies: Promise<FileServerKeptFile[]> | null = null
  const foldersNow = () => (folders ??= listProjectFolders(projectId, session))
  const copiesNow = () => (copies ??= lastKeptIn(session.organizationId, projectId, COPIES_AT_MOST))
  const opened = new Map<string, Promise<FiledIn>>()

  const whereCopiesLie = async ({ mounted, below }: MountPlace<Mounted>): Promise<Folder | null> => {
    const from = folded(joined(mounted.folder, parentOf(below)))
    const siblings = (await copiesNow()).filter((kept) => folded(parentOf(kept.path)) === from && placeIn([mounted], kept) !== null)
    if (siblings.length === 0) return null
    const seen = await documentsSeen(session, projectId, siblings.map(({ documentId }) => documentId))
    const latest = siblings.map(({ documentId }) => seen.get(documentId)?.folderId).find((folderId) => folderId)
    const folder = (await foldersNow()).find(({ id }) => id === latest)
    return writable(folder) ? folder : null
  }

  const wayOf = async ({ mounted, below }: MountPlace<Mounted>): Promise<Way> => {
    const steps = parentOf(below).split('/').filter(Boolean)
    const known = await foldersNow()
    if (meant) return wayInProject(steps.slice(meant.place.below.split('/').filter(Boolean).length), known, known.find(({ id }) => id === meant.folderId) ?? null)
    if (steps.length > 0) {
      const way = wayInProject(steps, known)
      for (let deep = 1; deep < way.missing.length; deep += 1) {
        const learned = await whereCopiesLie({ mounted, below: joined(...steps.slice(0, -deep), 'file') })
        if (learned) return wayInProject(steps.slice(-deep), known, learned)
      }
      return way
    }
    return { base: folderNamed(lastNameOf(mounted.folder), known.filter(({ parentId }) => !parentId)), missing: [] }
  }

  const alikeOf = async ({ base, missing: [first, ...rest] }: Way): Promise<FilingPlace['alike']> => {
    const known = await foldersNow()
    const like = folderLike(first, known.filter(({ parentId }) => (parentId ?? null) === (base?.id ?? null)))
    const closest = like && wayInProject(rest, known, like.folder).base
    return like && writable(closest) ? { folderId: closest.id, path: closest.path, because: like.because } : undefined
  }

  /** Whether the project has a folder of its own at the top, one that no copy brought along from the server. */
  const hasOwnFolders = async ({ mounted }: MountPlace<Mounted>): Promise<boolean> => {
    const brought = new Set((await copiesNow()).flatMap((kept) => {
      const [first, ...rest] = placeIn([mounted], kept)?.below.split('/') ?? []
      return rest.length > 0 ? [folderMatchKey(first)] : []
    }))
    return (await foldersNow()).some(({ parentId, name }) => !parentId && !brought.has(folderMatchKey(name)))
  }

  const look = async (place: MountPlace<Mounted>): Promise<FilingPlace> => {
    const learned = meant ? null : await whereCopiesLie(place)
    if (learned) return existing(learned)
    const way = await wayOf(place)
    const { base, missing } = way
    if (base && !writable(base)) return TOP_LEVEL
    if (missing.length === 0) return base ? existing(base) : TOP_LEVEL
    const path = joined(base?.path ?? '', ...missing)
    if (folderPathRefusal(path)) return TOP_LEVEL
    const alike = await alikeOf(way)
    const startsTree = !base && (await hasOwnFolders(place))
    return { folderId: base?.id ?? null, path, isNew: true, ...(startsTree ? { startsTree } : {}), ...(alike ? { alike } : {}) }
  }

  const make = async (place: MountPlace<Mounted>): Promise<FiledIn> => {
    const { folderId, path, isNew } = await look(place)
    if (!isNew) return { folderId, path, isNew }
    const { missing } = await wayOf(place)
    const wanted = missing.join('/')
    const made = await ensureProjectFolderPaths({ projectId, parentId: folderId, paths: [wanted] }, session)
    const madeId = made.ok ? made.folderIdByPath[wanted] : undefined
    return madeId ? { folderId: madeId, path, isNew: true } : TOP_LEVEL
  }

  return {
    look,
    open: (place) => {
      const key = JSON.stringify([place.mounted.server.id, place.mounted.folder, folded(parentOf(place.below))])
      const known = opened.get(key)
      if (known) return known
      const opening = make(place)
      opened.set(key, opening)
      return opening
    },
  }
}
