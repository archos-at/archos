'use client'

import { useId, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { MessageSquare } from 'lucide-react'
import { toast } from 'sonner'
import { createDesignSystem, designSystemFileUrl } from '@/adapters/api/design-systems-client'
import { onceStill } from '@/components/motion/once-still'
import { Button } from '@/components/ui/button'
import { LoadError } from '@/components/ui/load-error'
import { SettingsSectionIntro } from '@/components/settings/settings-panel'
import { PageHeader } from '@/components/ui/page-header'
import { useLeaveGuard } from '@/components/ui/use-leave-guard'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { README_ANCHOR, refusalsByAnchor } from '../lib/refusal-anchors'
import { useLogo } from '../lib/use-logo'
import { useLookDraft } from '../lib/use-look-draft'
import { useOfficeLook } from '../office-look/office-look-provider'
import { BASIC_ANCHORS, DesignSystemBasics } from './design-system-basics'
import { OwnWordsRow } from './design-language-rows'
import { DesignSystemMore, MORE_ANCHORS } from './design-system-more'
import { DesignSystemPreview } from './design-system-preview'
import { Disclosure, SLOT_ANCHORS } from './design-system-sections'
import { LookInvitation, chatFor } from './look-invitation'
import { LookSaveBar } from './look-save-bar'
import { LivingSheet, LookStage } from './look-stage'
import { FontsShownElsewhere, useOfficeFonts } from './office-fonts'

export interface DesignSystemEditorProps {
  /** Omit for the office's own; a project's own otherwise. */
  projectId?: string
  canManage: boolean
  /** Whether the agent can design here: it works from the office-look skill, so the office needs skills. */
  designsInChat: boolean
}

const PLACED: ReadonlySet<string> = new Set([...BASIC_ANCHORS, ...MORE_ANCHORS, README_ANCHOR])

export function DesignSystemEditor({ projectId, canManage, designsInChat }: DesignSystemEditorProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const look = useLookDraft(projectId, SLOT_ANCHORS)
  const { resolved, detail, saved, draft, uploads, misfits, open, standing, dirty, saving, change } = look
  const [creating, setCreating] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [fontsOpen, setFontsOpen] = useState(false)
  const rows = useRef<HTMLFormElement>(null)
  const rowsForm = useId()
  const { officeName, lookSaved } = useOfficeLook()
  const kind = projectId ? 'project' : 'office'
  const own = resolved !== null && resolved.scope === (projectId ? 'project' : 'organization')
  const editable = canManage && own
  const leaving = useLeaveGuard(editable && dirty)

  const stopping = useMemo(() => refusalsByAnchor([...open, ...standing], SLOT_ANCHORS), [open, standing])
  const refusals = useMemo(() => {
    const shown = new Map(stopping)
    for (const [anchor, problems] of misfits) shown.set(anchor, [...problems, ...(shown.get(anchor) ?? [])])
    return shown
  }, [stopping, misfits])
  const marked = [...stopping].filter(([anchor]) => PLACED.has(anchor)).flatMap(([, problems]) => problems)
  const unplaced = [...stopping].filter(([anchor]) => !PLACED.has(anchor)).flatMap(([, problems]) => problems)

  const create = async (): Promise<void> => {
    if (!resolved) return
    setCreating(true)
    try {
      await createDesignSystem({
        ...(projectId ? { projectId } : officeName ? { name: officeName } : {}),
        from: resolved.id,
      })
      await look.load()
      lookSaved()
    } catch {
      toast.error(t('invite.createError'))
    } finally {
      setCreating(false)
    }
  }

  const logoPath = draft?.design.assets.logo ?? null
  const logo = useLogo(logoPath && detail ? (uploads.get(logoPath) ?? designSystemFileUrl(detail.id, logoPath)) : null, detail?.revision)
  const missingFonts = useOfficeFonts(detail, draft?.design ?? null, uploads)
  const header = (action?: ReactNode) =>
    projectId ? (
      <div className="flex justify-end">
        <SettingsSectionIntro title={t('title')} />
        {action}
      </div>
    ) : (
      <PageHeader title={t('title')} subtitle={t('subtitle')} action={action} />
    )

  if (look.failed || !resolved || !detail || !draft || !saved) {
    return (
      <div className="flex flex-col gap-6">
        {header()}
        {look.failed ? (
          <LoadError title={t('loadError')} onRetry={look.load} />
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
          creating={creating}
          onCreate={() => void create()}
        />
      </div>
    )
  }

  const row = { design: draft.design, saved: saved.design, editable, refusals, onChange: change, busy: saving }
  const inner = [...refusals.keys()].some((anchor) => MORE_ANCHORS.includes(anchor) && !BASIC_ANCHORS.includes(anchor))

  const showFonts = (): void => {
    setMoreOpen(true)
    setFontsOpen(true)
    if (rows.current) onceStill(rows.current, () => rows.current?.querySelector('[data-testid="design-system-more-fonts"]')?.scrollIntoView({ block: 'center' }))
  }

  const save = (): void => {
    if (editable && dirty && !saving && !look.overtaken && open.length === 0) void look.save()
  }

  return (
    <div className="flex flex-col gap-6" data-testid="design-system-editor">
      {leaving}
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

      <div className="arrives grid items-start gap-6 lg:grid-cols-2 lg:gap-8 xl:grid-cols-[minmax(0,28.5rem)_minmax(0,1fr)]">
        <aside className="contents lg:sticky lg:top-4 lg:order-last lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          <div className="bg-background sticky top-0 z-10 -mx-2 -my-2 min-w-0 px-2 py-2 lg:static lg:m-0 lg:p-0">
            <LivingSheet design={draft.design} logo={logo} />
          </div>
          <div className="flex min-w-0 flex-col gap-5 empty:hidden max-lg:order-last">
            <FontsShownElsewhere families={missingFonts} />
            <DesignSystemPreview id={detail.id} dirty={dirty} />
          </div>
        </aside>
        <form
          id={rowsForm}
          ref={rows}
          noValidate
          className="border-border min-w-0 border-y"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <DesignSystemBasics
            {...row}
            logo={logo}
            onUploadLogo={(file) => void look.pickFile('logo', file)}
            onOwnFont={showFonts}
          />
          <div className="border-border border-t">
            <OwnWordsRow editable={editable} refusals={refusals} words={draft.readme} onWords={look.setWords} />
          </div>
          <div className="border-border border-t">
            <Disclosure id="settings" title={t('more.title')} open={moreOpen || inner} onToggle={setMoreOpen}>
              <DesignSystemMore
                {...row}
                onUpload={(slot, file) => void look.pickFile(slot, file)}
                onAddFonts={(slot, files) => void look.pickFonts(slot, files)}
                fontsOpen={fontsOpen}
                onFontsToggle={setFontsOpen}
              />
            </Disclosure>
          </div>
        </form>
      </div>

      {editable && dirty ? (
        <div className="sticky bottom-2 z-20 sm:bottom-4">
          <LookSaveBar
            overtaken={look.overtaken}
            marked={marked.length}
            unplaced={unplaced}
            blocked={open.length > 0}
            refused={standing.length > 0}
            saving={saving}
            onShow={() => rows.current?.querySelector('[data-testid="design-system-refusal"]')?.scrollIntoView({ block: 'center' })}
            onDiscard={look.discard}
            form={rowsForm}
            onTakeTheirs={() => void look.load()}
            onSaveOver={() => void look.save(true)}
          />
        </div>
      ) : null}
    </div>
  )
}
