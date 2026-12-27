'use client'

import { useId, useState, type JSX } from 'react'
import { ChevronDown, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { DrawingView, DrawnVersion } from '@/lib/plan-drawings/wire'
import type { PlanDrawings } from './use-plan-drawings'

/** Floats over the plan's top right corner once anybody drew on it: shows and hides the drawings, and beside it the choice of older versions to lay over it. */
export function DrawingsSwitch({ documentId, drawings, compact = false }: { documentId: string; drawings: PlanDrawings; compact?: boolean }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const label = useId()
  const [removing, setRemoving] = useState<DrawingView | null>(null)
  if (!drawings.any) return null
  return (
    <div
      className={cn(
        'bg-popover rounded-surface absolute top-3 right-5 z-[9] flex h-10 items-center gap-2 border pr-1 pl-3 shadow-md pointer-coarse:h-12 phone:right-[max(0.5rem,env(safe-area-inset-right))]',
        compact && 'top-16'
      )}
      data-testid="plan-drawings-switch"
    >
      <span id={label} className="text-sm">
        {compact && <Pencil aria-hidden className="size-4" />}
        <span className={cn(compact && 'sr-only')}>{t('preview.drawings.label')}</span>
      </span>
      <Switch
        className="scale-90"
        checked={drawings.shown}
        onCheckedChange={drawings.setShown}
        aria-labelledby={label}
        data-attr="plan-drawings-toggle"
      />
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className="size-7 pointer-coarse:size-10" aria-label={t('preview.drawings.versions')} data-attr="plan-drawings-versions">
            <ChevronDown className="size-4" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" sideOffset={10} className="w-80 p-2" data-testid="plan-drawings-menu">
          <Versions documentId={documentId} drawings={drawings} onRemove={setRemoving} />
        </PopoverContent>
      </Popover>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t('preview.drawings.removeTitle')}
        description={t('preview.drawings.removeText')}
        confirmLabel={t('preview.drawings.remove')}
        cancelLabel={t('preview.drawings.cancel')}
        onConfirm={async () => {
          if (removing) await drawings.remove(removing.id).catch(() => toast.error(t('preview.drawings.removeFailed')))
          setRemoving(null)
        }}
      />
    </div>
  )
}

function Versions({ documentId, drawings, onRemove }: { documentId: string; drawings: PlanDrawings; onRemove: (drawing: DrawingView) => void }): JSX.Element {
  const t = useTranslations(filesCopy)
  const current = drawings.versions.find((version) => version.current)
  const older = drawings.versions.filter((version) => !version.current)
  const byAgent = drawings.current.filter((drawing) => drawing.mayDelete && !drawing.mine)
  return (
    <>
      {current && <VersionRow version={current} isOther={false} on={drawings.shown} onChange={drawings.setShown} />}
      {byAgent.map((drawing) => (
        <div key={drawing.id} className="flex items-center gap-2 pr-1 pl-5 text-sm">
          <span className="text-muted-foreground min-w-0 flex-1 truncate">
            {t('preview.drawings.one', { title: drawing.title ?? t('preview.drawings.untitled'), name: drawing.authorName ?? '', page: drawing.page })}
          </span>
          <Button type="button" variant="ghost" size="icon" className="size-8 pointer-coarse:size-11" aria-label={t('preview.drawings.remove')} title={t('preview.drawings.remove')} data-attr="plan-drawing-remove" onClick={() => onRemove(drawing)}>
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </div>
      ))}
      {older.length > 0 && <p className="text-muted-foreground px-2 pt-3 pb-1 text-xs">{t('preview.drawings.older')}</p>}
      {older.map((version) => (
        <OlderVersion key={version.versionId} version={version} isOther={version.documentId !== documentId} drawings={drawings} />
      ))}
    </>
  )
}

function OlderVersion({ version, isOther, drawings }: { version: DrawnVersion; isOther: boolean; drawings: PlanDrawings }): JSX.Element {
  const t = useTranslations(filesCopy)
  const [isCopying, setCopying] = useState(false)
  const on = drawings.olderShown.has(version.versionId)
  const copy = async () => {
    setCopying(true)
    try {
      const copied = await drawings.copy(version)
      await drawings.showOlder(version, false)
      toast.success(t(copied > 0 ? 'preview.drawings.copied' : 'preview.drawings.copiedBefore', { count: copied }))
    } catch {
      toast.error(t('preview.drawings.copyFailed'))
    } finally {
      setCopying(false)
    }
  }
  return (
    <div>
      <VersionRow
        version={version}
        isOther={isOther}
        on={on}
        onChange={(shown) => void drawings.showOlder(version, shown).catch(() => toast.error(t('preview.drawings.loadFailed')))}
      />
      {on && drawings.mayDraw && (
        <Button type="button" variant="ghost" size="sm" className="ml-2" disabled={isCopying} onClick={() => void copy()} data-attr="plan-drawings-copy">
          {t('preview.drawings.copy')}
        </Button>
      )}
    </div>
  )
}

function VersionRow({ version, isOther, on, onChange }: { version: DrawnVersion; isOther: boolean; on: boolean; onChange: (on: boolean) => void }): JSX.Element {
  const t = useTranslations(filesCopy)
  const tChanges = useTranslations(documentChangesCopy)
  const label = useId()
  const number = tChanges('chip.revision', { number: version.number })
  const name = version.code ? tChanges('chip.index', { index: version.code }) : isOther ? version.filename : number
  return (
    <div className="flex items-center gap-3 rounded-control px-2 py-1.5">
      <div className="min-w-0 flex-1">
        <p id={label} className="truncate text-sm font-medium" title={isOther ? version.filename : undefined}>
          {name}
          {version.current && <span className="text-muted-foreground font-normal"> · {t('preview.drawings.thisVersion')}</span>}
        </p>
        <p className="text-muted-foreground truncate text-xs">
          {[t('preview.drawings.count', { count: version.drawings }), version.authors.join(', ')].filter(Boolean).join(' · ')}
        </p>
      </div>
      <Switch checked={on} onCheckedChange={onChange} aria-labelledby={label} data-attr="plan-drawings-version-toggle" />
    </div>
  )
}
