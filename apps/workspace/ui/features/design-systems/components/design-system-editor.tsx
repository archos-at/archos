'use client'

import { useCallback, useEffect, useMemo, useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { CircleAlert, MessageSquare } from 'lucide-react'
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
import { LoadError } from '@/components/ui/load-error'
import { PageHeader } from '@/components/ui/page-header'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { LANGUAGE_AXES } from '@/shared/document-design/compiler/language.mjs'
import { GENERAL_ANCHOR, README_ANCHOR, refusalsByAnchor } from '../lib/refusal-anchors'
import { Disclosure, FILE_SLOT_PATHS, RefusalNote, SLOT_ANCHORS } from './design-system-sections'
import { BASIC_COLOR_SLOTS, DesignSystemBasics } from './design-system-basics'
import { DesignLanguageRows } from './design-language-rows'
import { DesignSystemMore } from './design-system-more'
import { DesignSystemPreview } from './design-system-preview'
import { FontsShownElsewhere, useOfficeFonts } from './office-fonts'
import { LookInvitation, chatFor } from './look-invitation'
import { LookStage } from './look-stage'
import { useOfficeLook } from '../office-look/office-look-provider'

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

const SHOWN_ANCHORS: ReadonlySet<string> = new Set([
  GENERAL_ANCHOR,
  README_ANCHOR,
  ...LANGUAGE_AXES.map((axis) => `language.${axis}`),
  'assets.logo',
  'type.heading',
  'type.body',
  ...BASIC_COLOR_SLOTS.map((slot) => `color.${slot}`),
])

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
  const [moreOpen, setMoreOpen] = useState(false)
  const [fontsOpen, setFontsOpen] = useState(false)
  const { officeName, lookSaved } = useOfficeLook()
  const kind = projectId ? 'project' : 'office'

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
      await createDesignSystem({
        ...(projectId ? { projectId } : officeName ? { name: officeName } : {}),
        from: resolved.id,
      })
      await load()
      lookSaved()
    } catch (error) {
      refused(error, t('invite.createError'))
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

  const missingFonts = useOfficeFonts(detail, draft?.design ?? null)
  const header = (action?: ReactNode) => <PageHeader title={t('title')} action={action} />

  if (failed || !resolved || !detail || !draft) {
    return (
      <div className="flex flex-col gap-6">
        {header()}
        {failed ? (
          <LoadError title={t('loadError')} onRetry={load} />
        ) : (
          <LookStage design={null} className="max-w-[44rem] sm:p-8" />
        )}
      </div>
    )
  }

  if (!own) {
    const shown = resolved.scope === 'platform' && officeName ? { ...draft.design, name: officeName } : draft.design
    return (
      <div className="flex flex-col gap-6" data-testid="design-system-editor">
        {header()}
        <LookInvitation
          design={shown}
          projectId={projectId}
          officeName={officeName}
          canManage={canManage}
          designsInChat={designsInChat}
          creating={busy === 'create'}
          onCreate={() => void create()}
        />
      </div>
    )
  }

  const inner = [...refusals.keys()].some((anchor) => !SHOWN_ANCHORS.has(anchor))

  return (
    <div className="flex flex-col gap-6" data-testid="design-system-editor">
      {header(
        canManage && designsInChat ? (
          <Button asChild variant={dirty ? 'secondary' : 'default'} data-attr="appearance-chat-open">
            <Link href={`${chatFor(projectId)}&ask=${encodeURIComponent(t(`ask.change.${kind}`))}`}>
              <MessageSquare aria-hidden />
              {t('changeInChat')}
            </Link>
          </Button>
        ) : null
      )}

      {!canManage ? (
        <p className="text-muted-foreground text-sm" data-testid="design-system-read-only">
          {t(`readOnly.${kind}`)}
        </p>
      ) : null}

      {problems.length > 0 ? (
        <Alert variant="destructive" data-testid="design-system-refused">
          <CircleAlert aria-hidden />
          <AlertTitle>{t('refused.title')}</AlertTitle>
          <AlertDescription>
            {t('refused.summary', { count: problems.length })}
            <RefusalNote problems={refusals.get(GENERAL_ANCHOR)} />
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_336px]">
        <aside className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-4 lg:order-last">
          <LookStage design={draft.design} stacked />
          <FontsShownElsewhere families={missingFonts} />
          <DesignSystemPreview id={detail.id} dirty={dirty} />
        </aside>
        <div className="border-border min-w-0 border-y">
          <DesignSystemBasics
            design={draft.design}
            editable={editable}
            refusals={refusals}
            onChange={change}
            busy={busy !== null}
            onUploadLogo={(file) => uploadSlot('logo', file)}
            onOwnFont={() => {
              setMoreOpen(true)
              setFontsOpen(true)
              requestAnimationFrame(() =>
                document
                  .querySelector('[data-testid="design-system-more-fonts"]')
                  ?.scrollIntoView({ block: 'start' })
              )
            }}
          />
          <DesignLanguageRows
            design={draft.design}
            editable={editable}
            refusals={refusals}
            onChange={change}
            words={draft.readme}
            onWords={(readme) => setDraft((current) => (current ? { ...current, readme } : current))}
          />
          <div className="border-border border-t">
            <Disclosure id="settings" title={t('more.title')} open={moreOpen || inner}>
              <DesignSystemMore
                design={draft.design}
                editable={editable}
                refusals={refusals}
                onChange={change}
                busy={busy !== null}
                onUpload={uploadSlot}
                onAddFont={uploadFont}
                fontsOpen={fontsOpen}
              />
            </Disclosure>
          </div>
        </div>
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
