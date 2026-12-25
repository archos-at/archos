import type { JSX } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { getTranslations } from '@/i18n/server'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { decisionsHref } from '@/lib/project-decisions/wire'
import { cn } from '@/lib/utils'

/** The points and the questions nobody has decided are two lists. Whoever looks for what is undecided finds the other one. */
export async function OpenQuestionsLine({ projectId, count }: { projectId: string; count: number }): Promise<JSX.Element | null> {
  if (count === 0) return null
  const t = await getTranslations(decisionsCopy)
  return (
    <Link href={decisionsHref(projectId)} className={cn('text-muted-foreground hover:text-foreground flex min-h-8 items-center gap-1 self-start rounded-control text-sm pointer-coarse:min-h-11', FOCUS_RING)} data-attr="open-points-open-questions" data-testid="open-points-open-questions">
      {t('openQuestions', { count })}
      <ChevronRight className="size-4" aria-hidden />
    </Link>
  )
}
