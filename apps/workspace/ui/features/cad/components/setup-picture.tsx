'use client'

import type { JSX } from 'react'
import { Hand } from 'lucide-react'
import { Logo } from '@/components/brand/logo'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { Glide } from '../hooks/use-glide'
import type { PlanShape } from '../lib/plan-shapes'
import type { PlanTone } from '../lib/plan-tones'
import { SAMPLE_STORY } from '../lib/sample-story'
import { StorySpace } from './story-space'

const VIEW: Glide = { value: -0.62, to: () => undefined, jump: () => undefined }
const toneOf = ({ role }: PlanShape): PlanTone | null => (role === 'changed' ? 'changes' : null)

/** The whole idea in one look: the model on the left, the colleague beside it, one yes. */
export function SetupPicture(): JSX.Element {
  const t = useTranslations(cadCopy, 'setup.picture')
  return (
    <div
      className="bg-sheet rounded-surface pointer-events-none w-full overflow-hidden shadow-sm select-none"
      aria-hidden
      inert
      data-testid="cad-setup-picture"
    >
      <div className="bg-desk flex h-7 items-center gap-1.5 px-3">
        {[0, 1, 2].map((dot) => (
          <span key={dot} className="bg-muted-foreground/30 size-2 rounded-full" />
        ))}
      </div>
      <div className="flex min-h-56 items-stretch sm:min-h-80">
        <div className="flex min-w-0 flex-1 items-center p-3 sm:p-6">
          <StorySpace plan={SAMPLE_STORY} label="" toneOf={toneOf} yaw={VIEW} risen={1} still />
        </div>
        <div className="border-border bg-background flex w-[44%] max-w-64 shrink-0 flex-col gap-3 border-l p-3 text-xs sm:p-4 sm:text-sm">
          <Logo size="small" />
          <p className="bg-desk rounded-surface mt-auto ml-4 px-3 py-2 text-pretty">{t('ask')}</p>
          <div className="bg-sheet rounded-surface flex flex-col gap-2.5 p-3 shadow-sm">
            <p className="flex items-baseline gap-2 text-pretty">
              <span className="bg-info size-2 shrink-0 rounded-full" />
              {t('answer')}
            </p>
            <p className="text-muted-foreground flex items-center gap-1.5">
              <Hand className="size-3.5 shrink-0" />
              {t('accept')}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
