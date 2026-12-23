'use client'

import { useId, type JSX } from 'react'
import { ChevronDown, Hand, ListChecks, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useTranslations } from '@/i18n'
import { workModeCopy } from '@/i18n/namespaces/work-mode'
import { WORK_MODES, type WorkMode, type WorkModeView } from '@/lib/autonomy/wire'
import { cn } from '@/lib/utils'
import { useWorkMode, lookAgain } from '../hooks/use-work-mode'

const GLYPH: Record<WorkMode, LucideIcon> = { ask: Hand, report: ListChecks }

export interface WorkModeSwitchViewProps {
  view: WorkModeView
  onChoose: (mode: WorkMode) => void
  onOpen?: () => void
  disabled?: boolean
  className?: string
}

export function WorkModeSwitchView({ view, onChoose, onOpen, disabled = false, className }: WorkModeSwitchViewProps): JSX.Element {
  const t = useTranslations(workModeCopy)
  const id = useId()
  const { mode } = view
  const Glyph = GLYPH[mode]
  const label = t(`modes.${mode}.label`)
  return (
    <Popover onOpenChange={(open) => open && onOpen?.()}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          aria-label={t('trigger', { mode: label })}
          title={t('trigger', { mode: label })}
          data-testid="work-mode-trigger"
          data-mode={mode}
          className={cn(
            'h-8 gap-1.5 rounded-control px-2 text-xs font-medium @max-xl:size-8 @max-xl:px-0',
            mode === 'ask' ? 'text-muted-foreground' : 'bg-foreground/10 text-foreground',
            className
          )}
        >
          <Glyph className="size-3.5 @max-xl:size-4" aria-hidden />
          <span className="truncate @max-xl:hidden">{label}</span>
          <ChevronDown className="size-3 @max-xl:hidden" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" sideOffset={8} className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-1 p-2" data-testid="work-mode">
        <RadioGroup value={mode} onValueChange={(next) => onChoose(next as WorkMode)} aria-label={t('title')} className="gap-0.5">
          {WORK_MODES.map((one) => {
            const off = one === 'report' && !view.allowed
            return (
              <label
                key={one}
                htmlFor={`${id}-${one}`}
                className={cn(
                  'flex items-start gap-2.5 rounded-control p-2 pointer-coarse:py-3',
                  off ? 'cursor-not-allowed opacity-60' : 'hover:bg-hover cursor-pointer'
                )}
              >
                <RadioGroupItem id={`${id}-${one}`} value={one} disabled={off} aria-describedby={`${id}-${one}-hint`} className="mt-0.5" />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium">{t(`modes.${one}.label`)}</span>
                  <span id={`${id}-${one}-hint`} className="text-muted-foreground text-xs text-pretty">
                    {t(`modes.${one}.hint`)}
                  </span>
                </span>
              </label>
            )
          })}
        </RadioGroup>
        <p className="text-muted-foreground px-2 pt-1 pb-1 text-xs">{t(view.allowed ? 'scope' : 'officeOff')}</p>
      </PopoverContent>
    </Popover>
  )
}

/** Whether changes wait for the person's yes, where they write. Not shown until it is known which one is in force. */
export function WorkModeSwitch({
  turnRunning,
  disabled,
  className,
}: {
  turnRunning: boolean
  disabled?: boolean
  className?: string
}): JSX.Element | null {
  const t = useTranslations(workModeCopy)
  const { view, choose } = useWorkMode(turnRunning)
  if (!view) return null
  return (
    <WorkModeSwitchView
      view={view}
      onChoose={(mode) => void choose(mode).catch(() => toast.error(t('saveFailed')))}
      onOpen={lookAgain}
      disabled={disabled}
      className={className}
    />
  )
}
