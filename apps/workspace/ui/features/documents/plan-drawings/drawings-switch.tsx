'use client'

import { useId, useState, type JSX } from 'react'
import { ChevronDown, Copy, Eye, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { PRODUCT_NAME } from '@/lib/brand'
import { cn } from '@/lib/utils'
import type { DrawingView, DrawnVersion } from '@/lib/plan-drawings/wire'
import type { PlanDrawings } from './use-plan-drawings'
import { useVersionName } from './use-version-name'

/** Floats over the plan's top right corner once anybody drew on it: shows and hides the drawings, and beside it the choice of older versions to lay over it. */
export function DrawingsSwitch({ drawings, compact = false }: { drawings: PlanDrawings; compact?: boolean }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const label = useId()
  const [removing, setRemoving] = useState<DrawingView | null>(null)
  if (!drawings.any) return null
  const older = drawings.versions.filter((version) => !version.current)
  const removable = drawings.current.filter((drawing) => drawing.mayDelete && !drawing.mine)
  const isEmpty = drawings.current.length === 0 && drawings.olderShown.size === 0
  const show = (shown: boolean) => {
    if (shown && isEmpty && older.length > 0) void drawings.showOlder(older[0], true).catch(() => toast.error(t('preview.drawings.loadFailed')))
    else drawings.setShown(shown)
  }
  return (
    <div
      className={cn(
        'arrives bg-popover rounded-surface absolute top-3 right-5 z-[9] flex h-10 items-center gap-2 px-3 shadow-md pointer-coarse:h-12 phone:right-[max(0.5rem,env(safe-area-inset-right))]',
        compact && 'top-16'
      )}
      data-testid="plan-drawings-switch"
    >
      <span id={label} className="text-sm">
        {compact && <Eye aria-hidden className="size-4" />}
        <span className={cn(compact && 'sr-only')}>{t('preview.drawings.label')}</span>
      </span>
      <Switch
        className="scale-90"
        checked={drawings.shown && !isEmpty}
        onCheckedChange={show}
        aria-labelledby={label}
        data-attr="plan-drawings-toggle"
      />
      {older.length + removable.length > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="-mr-2 size-7 pointer-coarse:size-10" aria-label={t('preview.drawings.versions')} data-attr="plan-drawings-versions">
              <ChevronDown className="size-4" aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" sideOffset={10} className="w-80 p-2" data-testid="plan-drawings-menu">
            <Menu older={older} removable={removable} drawings={drawings} onRemove={setRemoving} />
          </PopoverContent>
        </Popover>
      )}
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

interface MenuProps {
  older: readonly DrawnVersion[]
  removable: readonly DrawingView[]
  drawings: PlanDrawings
  onRemove: (drawing: DrawingView) => void
}

function Menu({ older, removable, drawings, onRemove }: MenuProps): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <>
      {removable.length > 0 && <p className="text-muted-foreground px-2 pt-1 pb-1 text-xs">{t('preview.drawings.byAgent', { productName: PRODUCT_NAME })}</p>}
      {removable.map((drawing) => (
        <div key={drawing.id} className="flex items-center gap-2 pr-1 pl-2 text-sm">
          <span className="min-w-0 flex-1 truncate">
            {t('preview.drawings.one', { title: drawing.title ?? t('preview.drawings.untitled'), page: drawing.page })}
          </span>
          <Button type="button" variant="ghost" size="icon" className="size-8 pointer-coarse:size-11" aria-label={t('preview.drawings.remove')} title={t('preview.drawings.remove')} data-attr="plan-drawing-remove" onClick={() => onRemove(drawing)}>
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </div>
      ))}
      {older.length > 0 && <p className="text-muted-foreground px-2 pt-1 pb-1 text-xs">{t('preview.drawings.older')}</p>}
      {older.map((version) => (
        <OlderVersion key={version.versionId} version={version} drawings={drawings} />
      ))}
    </>
  )
}

function OlderVersion({ version, drawings }: { version: DrawnVersion; drawings: PlanDrawings }): JSX.Element {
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
  const label = useId()
  const nameOf = useVersionName(drawings.documentId)
  return (
    <div className="px-2 py-1.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p id={label} className="truncate text-sm font-medium" title={version.filename}>
            {nameOf(version)}
          </p>
          <p className="text-muted-foreground truncate text-xs">
            {[t('preview.drawings.count', { count: version.drawings }), version.authors.join(', ')].filter(Boolean).join(' · ')}
          </p>
        </div>
        <Switch
          checked={on}
          onCheckedChange={(shown) => void drawings.showOlder(version, shown).catch(() => toast.error(t('preview.drawings.loadFailed')))}
          aria-labelledby={label}
          data-attr="plan-drawings-version-toggle"
        />
      </div>
      {on && drawings.mayDraw && (
        <Button type="button" variant="secondary" size="sm" className="mt-2 w-full gap-1.5" disabled={isCopying} onClick={() => void copy()} data-attr="plan-drawings-copy">
          <Copy className="size-3.5" aria-hidden />
          {t('preview.drawings.copy')}
        </Button>
      )}
    </div>
  )
}
