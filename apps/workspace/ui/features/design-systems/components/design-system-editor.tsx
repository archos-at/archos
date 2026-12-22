'use client'

import { useCallback, useEffect, useMemo, useState, type JSX } from 'react'
import { CircleAlert } from 'lucide-react'
import { toast } from 'sonner'
import {
  DesignSystemRefusedError,
  createDesignSystem,
  getDesignSystem,
  putDesignSystemFile,
  resolveDesignSystem,
  updateDesignSystem,
  type DesignJson,
  type DesignSystemDetail,
  type FaceSlot,
  type ResolvedDesignSystem,
} from '@/adapters/api/design-systems-client'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { GENERAL_ANCHOR, refusalsByAnchor } from '../lib/refusal-anchors'
import { FILE_SLOT_PATHS, RefusalNote, SLOT_ANCHORS } from './design-system-sections'
import { DesignSystemBasics } from './design-system-basics'
import { DesignSystemMore } from './design-system-more'
import { DesignSystemSamplePage } from './design-system-sample-page'
import { DesignSystemPreview } from './design-system-preview'
import { DesignInChat } from './design-in-chat'

export interface DesignSystemEditorProps {
  /** Omit for the office's own; a project's own otherwise. */
  projectId?: string
  /** `org:design-systems:manage` for the office's, `project:manage` for a project's. */
  canManage: boolean
  /** Whether the agent can design here: it works from the office-look skill, so the office needs skills. */
  designsInChat: boolean
}

interface Draft {
  design: DesignJson
  readme: string
}

type Busy = 'save' | 'create' | 'upload' | null

const fontPath = (file: File): string => `fonts/${file.name.replace(/[^A-Za-z0-9._-]/g, '-')}`

function draftOf(detail: DesignSystemDetail): Draft {
  return { design: structuredClone(detail.design), readme: detail.readme ?? '' }
}

export function DesignSystemEditor({ projectId, canManage, designsInChat }: DesignSystemEditorProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const [resolved, setResolved] = useState<ResolvedDesignSystem | null>(null)
  const [detail, setDetail] = useState<DesignSystemDetail | null>(null)
  const [saved, setSaved] = useState<Draft | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [problems, setProblems] = useState<string[]>([])
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<Busy>(null)
  const [fontsOpen, setFontsOpen] = useState(false)

  const load = useCallback(async (): Promise<void> => {
    setFailed(false)
    try {
      const system = await resolveDesignSystem(projectId)
      const read = await getDesignSystem(system.id)
      setResolved(system)
      setDetail(read)
      setSaved(draftOf(read))
      setDraft(draftOf(read))
    } catch {
      setFailed(true)
    }
  }, [projectId])

  useEffect(() => {
    void load()
  }, [load])

  const own = resolved !== null && resolved.scope === (projectId ? 'project' : 'organization')
  const editable = canManage && own
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved])
  const refusals = useMemo(() => refusalsByAnchor(problems, SLOT_ANCHORS), [problems])

  const change = useCallback((edit: (design: DesignJson) => void) => {
    setDraft((current) => {
      if (!current) return current
      const design = structuredClone(current.design)
      edit(design)
      return { ...current, design }
    })
  }, [])

  const refused = (error: unknown, fallback: string): void => {
    if (error instanceof DesignSystemRefusedError) setProblems(error.problems)
    else toast.error(fallback)
  }

  const refreshFiles = async (id: string): Promise<void> => {
    const read = await getDesignSystem(id)
    setDetail(read)
  }

  const save = async (): Promise<void> => {
    if (!detail || !draft) return
    setBusy('save')
    try {
      await updateDesignSystem(detail.id, draft)
      setProblems([])
      setSaved(structuredClone(draft))
      await refreshFiles(detail.id)
      toast.success(t('saved'))
    } catch (error) {
      refused(error, t('saveError'))
    } finally {
      setBusy(null)
    }
  }

  const create = async (): Promise<void> => {
    if (!resolved) return
    setBusy('create')
    try {
      await createDesignSystem({ ...(projectId ? { projectId } : {}), from: resolved.id })
      await load()
      toast.success(t('inUse.created'))
    } catch (error) {
      refused(error, t('inUse.createError'))
    } finally {
      setBusy(null)
    }
  }

  const upload = async (
    path: string,
    file: File,
    name: (design: DesignJson) => void
  ): Promise<void> => {
    if (!detail) return
    setBusy('upload')
    try {
      await putDesignSystemFile(detail.id, path, file)
      await refreshFiles(detail.id)
      change(name)
    } catch (error) {
      refused(error, t('files.uploadError'))
    } finally {
      setBusy(null)
    }
  }

  const uploadSlot = (slot: string, file: File): void => {
    const path = FILE_SLOT_PATHS[slot]
    const group = path.startsWith('assets/') ? 'assets' : 'templates'
    void upload(path, file, (design) => void (design[group][slot] = path))
  }

  const uploadFont = (slot: string, key: string, file: File): void => {
    const path = fontPath(file)
    void upload(
      path,
      file,
      (design) => void ((design.type as Record<string, FaceSlot>)[slot].files[key] = path)
    )
  }

  if (failed) return <LoadError title={t('loadError')} onRetry={load} />
  if (!resolved || !detail || !draft) return <Skeleton className="h-96 w-full" />

  const general = refusals.get(GENERAL_ANCHOR)

  return (
    <div className="flex flex-col gap-6" data-testid="design-system-editor">
      {canManage && designsInChat ? <DesignInChat projectId={projectId} own={own} /> : null}

      {!own ? (
        <Card>
          <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-prose text-sm">
              {t(resolved.scope === 'platform' ? 'inUse.platform' : 'inUse.office')}
            </p>
            {canManage ? (
              <BusyButton
                data-attr="appearance-system-create"
                variant="secondary"
                busy={busy === 'create'}
                busyLabel={t('inUse.creating')}
                onClick={() => void create()}
              >
                {t(projectId ? 'inUse.create.project' : 'inUse.create.office')}
              </BusyButton>
            ) : null}
          </CardContent>
        </Card>
      ) : !canManage ? (
        <p className="text-muted-foreground text-sm" data-testid="design-system-read-only">
          {t(projectId ? 'readOnly.project' : 'readOnly.office')}
        </p>
      ) : null}

      {problems.length > 0 ? (
        <Alert variant="destructive" data-testid="design-system-refused">
          <CircleAlert aria-hidden />
          <AlertTitle>{t('refused.title')}</AlertTitle>
          <AlertDescription>
            {t('refused.summary', { count: problems.length })}
            <RefusalNote problems={general} />
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <DesignSystemBasics
            design={draft.design}
            editable={editable}
            refusals={refusals}
            onChange={change}
            busy={busy !== null}
            onUploadLogo={(file) => uploadSlot('logo', file)}
            onChangeFont={() => {
              setFontsOpen(true)
              requestAnimationFrame(() =>
                document
                  .querySelector('[data-testid="design-system-more-fonts"]')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              )
            }}
          />
          <DesignSystemMore
            design={draft.design}
            editable={editable}
            refusals={refusals}
            onChange={change}
            readme={draft.readme}
            onReadme={(readme) =>
              setDraft((current) => (current ? { ...current, readme } : current))
            }
            busy={busy !== null}
            onUpload={uploadSlot}
            onAddFont={uploadFont}
            fontsOpen={fontsOpen}
          />
        </div>
        <aside className="flex flex-col gap-6 lg:sticky lg:top-4">
          <Card>
            <CardHeader>
              <CardTitle>{t('sample.title')}</CardTitle>
              <CardDescription>{t('sample.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <DesignSystemSamplePage design={draft.design} />
            </CardContent>
          </Card>
          <DesignSystemPreview id={detail.id} revision={detail.revision} dirty={dirty} />
        </aside>
      </div>

      {editable && dirty ? (
        <div
          className="bg-sheet sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-3 rounded-lg p-3 shadow-md"
          data-testid="design-system-save-bar"
        >
          <p className="mr-auto pl-1 text-sm font-medium">{t('unsaved')}</p>
          <Button
            data-attr="appearance-draft-discard"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => {
              setDraft(saved ? structuredClone(saved) : draft)
              setProblems([])
            }}
          >
            {t('discard')}
          </Button>
          <BusyButton
            data-attr="appearance-draft-save"
            busy={busy === 'save'}
            busyLabel={t('saving')}
            disabled={busy !== null && busy !== 'save'}
            onClick={() => void save()}
          >
            {t('save')}
          </BusyButton>
        </div>
      ) : null}
    </div>
  )
}
