'use client'

import { useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadLeftOut } from '@/lib/cad/wire'

const NAMED = 2

/** What somebody might expect in the change and is not in it, each with the reason. */
export function LeftOutList({ leftOut }: { leftOut: readonly CadLeftOut[] }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const [whole, setWhole] = useState(false)
  if (leftOut.length === 0) return null
  const more = leftOut.length - NAMED
  return (
    <div className="flex flex-col items-start gap-1 text-sm" data-testid="cad-left-out">
      <p className="text-meta text-muted-foreground">{t('change.leftOut')}</p>
      <ul className="flex flex-col gap-1">
        {(whole ? leftOut : leftOut.slice(0, NAMED)).map(({ what, why, unlike }, index) => (
          <li key={index} className="text-pretty [overflow-wrap:anywhere]">
            <span className="font-medium">{what}</span>
            <span className="text-muted-foreground">: {why ?? t(`change.unlike.${unlike ?? 'no_composite'}`)}</span>
          </li>
        ))}
      </ul>
      {more > 0 && !whole && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground -ml-2 px-2"
          onClick={() => setWhole(true)}
          data-attr="cad-change-left-out-more"
        >
          {t('change.leftOutMore', { count: more })}
        </Button>
      )}
    </div>
  )
}
