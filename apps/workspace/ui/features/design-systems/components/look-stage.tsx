'use client'

import { useState, type ComponentProps, type JSX } from 'react'
import { Maximize2 } from 'lucide-react'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { cn } from '@/lib/utils'
import { DesignSystemSamplePage } from './design-system-sample-page'
import { DesignSystemSampleSlide } from './design-system-sample-slide'
import { DesignSystemSampleTable } from './design-system-sample-table'

const SPREAD = 'grid gap-4 @min-[34rem]/look:grid-cols-[304fr_312fr] @min-[34rem]/look:gap-6'

interface LookProps {
  design: DesignJson | null
  logo?: string | null
}

/** The office's documents lying on the desk: what a look is judged by, wherever one is shown. */
export function LookStage({ design, logo = null, className, ...props }: LookProps & ComponentProps<'div'>): JSX.Element {
  return (
    <div data-testid="look-stage" className={cn('bg-desk rounded-surface p-4 @container/look sm:p-6', className)} {...props}>
      <LookSpread design={design} logo={logo} />
    </div>
  )
}

function LookSpread({ design, logo }: LookProps): JSX.Element {
  if (!design) {
    return (
      <div className={SPREAD} aria-busy>
        <Skeleton className="bg-sheet aspect-[210/297] w-full" />
        <div className="flex flex-col gap-4 @min-[34rem]/look:gap-6">
          <Skeleton className="bg-sheet aspect-video w-full" />
          <Skeleton className="bg-sheet w-full flex-1 @max-[34rem]/look:hidden" />
        </div>
      </div>
    )
  }
  return (
    <div className={SPREAD}>
      <DesignSystemSamplePage design={design} logo={logo} />
      <div className="flex min-w-0 flex-col gap-4 @min-[34rem]/look:gap-6">
        <DesignSystemSampleSlide design={design} logo={logo} />
        <DesignSystemSampleTable design={design} className="min-h-0 flex-1 @max-[34rem]/look:hidden" />
      </div>
    </div>
  )
}

/** The sheet a person works on: large beside the choices, small and pinned above them on a phone, full size on a press. */
export function LivingSheet({ design, logo }: { design: DesignJson; logo: string | null }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const [large, setLarge] = useState(false)
  return (
    <>
      <button
        type="button"
        data-attr="appearance-sheet-enlarge"
        data-testid="look-stage"
        aria-label={t('enlarge')}
        className={cn('bg-desk rounded-surface group relative block w-full cursor-zoom-in p-3 text-left sm:p-6', FOCUS_RING)}
        onClick={() => setLarge(true)}
      >
        <span className="flex items-start gap-3 lg:mx-auto lg:max-w-[max(16rem,calc((100dvh-20.5rem)/1.98))] lg:flex-col lg:gap-5">
          <DesignSystemSamplePage design={design} logo={logo} className="max-lg:w-[36%] max-lg:max-w-44" />
          <DesignSystemSampleSlide design={design} logo={logo} className="max-lg:max-w-80 max-lg:flex-1" />
        </span>
        <span
          aria-hidden
          className="bg-sheet absolute right-3 bottom-3 grid size-8 place-items-center rounded-full opacity-0 shadow-sm transition-opacity duration-quick group-hover:opacity-100 group-focus-visible:opacity-100 max-lg:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none"
        >
          <Maximize2 className="size-4" />
        </span>
      </button>
      <Dialog open={large} onOpenChange={setLarge}>
        <DialogContent
          fullScreenOnMobile
          aria-describedby={undefined}
          className="bg-desk block max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[min(94vw,72rem)]"
          data-testid="look-enlarged"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{t('enlarged')}</DialogTitle>
          </DialogHeader>
          <div className="@container/look pt-8">
            <LookSpread design={design} logo={logo} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
