'use client'

import { useEffect, useState, type JSX } from 'react'
import { CircleHelp } from 'lucide-react'
import { ToolbarIconButton } from '@/components/ui/floating-toolbar'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'

const GESTURES = ['line', 'area', 'rectangle'] as const
type Gesture = (typeof GESTURES)[number]

const DOT = { r: 2.6, fill: 'var(--popover)', stroke: 'currentColor', strokeWidth: 1.4 }

function Picture({ gesture }: { gesture: Gesture }): JSX.Element {
  return (
    <svg viewBox="0 0 48 32" className="text-foreground h-8 w-12 shrink-0" aria-hidden fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
      {gesture === 'line' && (
        <>
          <polyline points="6,24 20,8 34,20 43,9" />
          {[[6, 24], [20, 8], [34, 20], [43, 9]].map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} {...DOT} />)}
        </>
      )}
      {gesture === 'area' && (
        <>
          <polygon points="8,24 18,6 40,10 36,26" fill="currentColor" fillOpacity={0.1} />
          {[[18, 6], [40, 10], [36, 26]].map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} {...DOT} />)}
          <circle cx={8} cy={24} r={4.2} fill="currentColor" stroke="none" />
        </>
      )}
      {gesture === 'rectangle' && (
        <>
          <rect x={7} y={7} width={30} height={18} fill="currentColor" fillOpacity={0.1} strokeDasharray="3 2.5" />
          <circle cx={7} cy={7} {...DOT} />
          <path d="M36 23 l0 8.5 l2.4 -2.2 l2.2 4.2 l1.6 -0.8 l-2.1 -4.1 l3.2 -0.3 z" fill="currentColor" stroke="var(--popover)" strokeWidth={0.8} />
        </>
      )}
    </svg>
  )
}

const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

export function MeasureHelp({ touch, onSheet }: { touch: boolean; onSheet: boolean }): JSX.Element {
  const t = useTranslations(filesCopy)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '?' || event.defaultPrevented || typing(event.target)) return
      event.preventDefault()
      setOpen((was) => !was)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const gestures = touch ? GESTURES.filter((gesture) => gesture !== 'rectangle') : GESTURES
  const device = touch ? 'touch' : 'pointer'
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <ToolbarIconButton
          aria-label={t('review.measure.help.open')}
          aria-keyshortcuts="?"
          title={touch ? undefined : `${t('review.measure.help.open')} (?)`}
          data-testid="measure-help"
          data-attr="measure-help"
        >
          <CircleHelp aria-hidden />
        </ToolbarIconButton>
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={10} className="flex w-80 flex-col gap-3" data-testid="measure-help-card">
        <h2 className="text-name">{t('review.measure.help.title')}</h2>
        <ul className="flex flex-col gap-3">
          {gestures.map((gesture) => (
            <li key={gesture} className="flex items-center gap-3" data-testid={`measure-help-${gesture}`}>
              <Picture gesture={gesture} />
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-medium">{t(`review.measure.help.${gesture}.name`)}</span>
                <span className="text-meta text-muted-foreground text-pretty">{t(`review.measure.help.${gesture}.${device}`)}</span>
              </span>
            </li>
          ))}
        </ul>
        {onSheet && (
          <p className="text-meta text-muted-foreground text-pretty" data-testid="measure-help-sheet">
            {t('review.measure.help.sheet')}
          </p>
        )}
        {!touch && (
          <dl className="text-meta text-muted-foreground grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 border-t pt-3">
            {(['free', 'undo', 'cancel'] as const).map((key) => (
              <div key={key} className="contents">
                <dt className="justify-self-start">
                  <Kbd>{t(`review.measure.help.keys.${key}.key`)}</Kbd>
                </dt>
                <dd className="m-0">{t(`review.measure.help.keys.${key}.does`)}</dd>
              </div>
            ))}
          </dl>
        )}
      </PopoverContent>
    </Popover>
  )
}
