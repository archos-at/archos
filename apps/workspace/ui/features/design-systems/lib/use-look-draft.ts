'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import {
  DesignSystemRefusedError,
  deleteDesignSystemFile,
  getDesignSystem,
  putDesignSystemFile,
  resolveDesignSystem,
  updateDesignSystem,
  type DesignJson,
  type DesignSystemDetail,
  type FaceSlot,
  type ResolvedDesignSystem,
} from '@/adapters/api/design-systems-client'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { withSavedWeight } from './design-language'
import { openProblems, standingProblems, type Refusal } from './look-problems'
import { nameSlotFile, namedPaths, replacedPaths, setFonts, takeFonts, takeSlotFile, type FileSlot, type Uploads } from './look-uploads'
import { anchorOf } from './refusal-anchors'

interface Draft {
  design: DesignJson
  readme: string
}

class Overtaken extends Error {}

const NO_UPLOADS: Uploads = new Map()

const same = (a: Draft | null, b: Draft | null): boolean => JSON.stringify(a) === JSON.stringify(b)

const draftOf = ({ design, readme }: DesignSystemDetail): Draft => ({ design: structuredClone(design), readme })

/** Stores what the draft names and nobody has saved yet, and answers the revision the look then has. */
async function storeUploads(id: string, draft: Draft, saved: Draft | null, uploads: Uploads, over: boolean, stored: Set<string>): Promise<string | null> {
  const wanted = [...new Set(namedPaths(draft.design))].filter((path) => uploads.has(path))
  if (wanted.length === 0) return null
  for (const path of wanted) {
    await putDesignSystemFile(id, path, uploads.get(path) as Blob)
    stored.add(path)
  }
  const read = await getDesignSystem(id)
  if (!over && !same(draftOf(read), saved)) throw new Overtaken()
  return read.revision
}

/** A look being edited: what is saved, what is not yet, and what stands in the way of saving it. */
export function useLookDraft(projectId: string | undefined, anchors: readonly string[]) {
  const t = useTranslations(designSystemsCopy)
  const [resolved, setResolved] = useState<ResolvedDesignSystem | null>(null)
  const [detail, setDetail] = useState<DesignSystemDetail | null>(null)
  const [saved, setSaved] = useState<Draft | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [uploads, setUploads] = useState<Uploads>(NO_UPLOADS)
  const [misfits, setMisfits] = useState<ReadonlyMap<string, readonly string[]>>(new Map())
  const [overtaken, setOvertaken] = useState(false)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const stored = useRef(new Set<string>())

  const settle = useCallback((read: DesignSystemDetail): void => {
    setDetail(read)
    setSaved(draftOf(read))
    setOvertaken(false)
    setRefusal(null)
    setMisfits(new Map())
  }, [])

  const load = useCallback(async (): Promise<void> => {
    setFailed(false)
    try {
      const system = await resolveDesignSystem(projectId)
      const read = await getDesignSystem(system.id)
      setResolved(system)
      settle(read)
      setDraft(draftOf(read))
      setUploads(NO_UPLOADS)
    } catch {
      setFailed(true)
    }
  }, [projectId, settle])

  useEffect(() => {
    void load()
  }, [load])

  const change = useCallback((edit: (design: DesignJson) => void): void => {
    setDraft((current) => {
      if (!current) return current
      const design = structuredClone(current.design)
      edit(design)
      return { ...current, design: saved ? withSavedWeight(design, saved.design) : design }
    })
  }, [saved])

  const setWords = useCallback((readme: string): void => setDraft((current) => (current ? { ...current, readme } : current)), [])

  const refused = (error: unknown, design: DesignJson, fallback: string): void => {
    if (error instanceof DesignSystemRefusedError) setRefusal({ problems: error.problems, design })
    else if (error instanceof Overtaken || (error instanceof ApiRequestError && error.status === 409)) setOvertaken(true)
    else toast.error(fallback)
  }

  const save = async (over = false): Promise<void> => {
    if (!detail || !draft || !saved) return
    setSaving(true)
    try {
      const known = over ? (await getDesignSystem(detail.id)).revision : detail.revision
      const revision = await storeUploads(detail.id, draft, saved, uploads, over, stored.current)
      await updateDesignSystem(detail.id, { ...draft, revision: revision ?? known })
      const unused = [...stored.current].filter((path) => !namedPaths(draft.design).includes(path))
      const replaced = [...new Set([...replacedPaths(saved.design, draft.design, draft.readme), ...unused])]
      await Promise.allSettled(replaced.map((path) => deleteDesignSystemFile(detail.id, path)))
      const read = await getDesignSystem(detail.id)
      stored.current.clear()
      settle(read)
      setDraft((current) => (current === draft ? draftOf(read) : current))
      toast.success(t('saved'))
    } catch (error) {
      refused(error, draft.design, t('saveError'))
      const read = await getDesignSystem(detail.id).catch(() => null)
      if (read && same(draftOf(read), saved)) setDetail(read)
    } finally {
      setSaving(false)
    }
  }

  const discard = (): void => {
    setDraft(saved ? structuredClone(saved) : null)
    setUploads(NO_UPLOADS)
    setMisfits(new Map())
    setRefusal(null)
  }

  const note = (anchor: string, problems: readonly string[]): void =>
    setMisfits((all) => {
      const next = new Map(all)
      if (problems.length > 0) next.set(anchor, problems)
      else next.delete(anchor)
      return next
    })

  const hold = (files: readonly (readonly [string, Blob])[]): void => setUploads((all) => new Map([...all, ...files]))

  const pickFile = async (slot: FileSlot, file: File): Promise<void> => {
    const anchor = `${slot === 'logo' || slot === 'letterhead' ? 'assets' : 'templates'}.${slot}`
    const taken = await takeSlotFile(slot, file)
    note(anchor, 'problem' in taken ? [taken.problem] : [])
    if ('problem' in taken) return
    hold([[taken.path, file]])
    change((design) => nameSlotFile(design, slot, taken.path))
  }

  const pickFonts = async (slot: string, files: readonly File[]): Promise<void> => {
    if (!draft) return
    const { fonts, refused: unread } = await takeFonts(files, (draft.design.type as Record<string, FaceSlot>)[slot])
    note(`type.${slot}`, unread.map((problem) => `type.${slot} ${problem}`))
    hold(fonts.map(({ path, file }) => [path, file]))
    change((design) => setFonts(design, slot, fonts, { name: t('type.ownLicence'), text: null, embed: false }))
  }

  const design = draft?.design ?? null
  const open = useMemo(() => (design ? openProblems(design) : []), [design])
  const standing = useMemo(
    () => (refusal && design ? standingProblems(refusal, design, (problem) => anchorOf(problem, anchors)) : []),
    [refusal, design, anchors]
  )
  const dirty = useMemo(() => !same(draft, saved), [draft, saved])

  return { resolved, detail, saved, draft, uploads, misfits, overtaken, open, standing, dirty, failed, saving, load, change, setWords, save, discard, pickFile, pickFonts }
}
