'use client'

import { useState, type JSX } from 'react'
import { InspectorGroup } from '@/components/ui/inspector-group'
import { CopySwitch, CopyingSentence, problemOf, useCadClient, useSharedModel } from '@/features/cad'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { isSentHere } from '@/lib/cad/states/state-wire'
import { cn } from '@/lib/utils'
import { Arrival } from '@/components/motion/height-arrival'

/** At the model itself: whether it still follows what somebody has open, and the switch for that. */
export function ModelCopying({
  projectId,
  documentId,
  mayChange,
  className,
}: {
  projectId: string | null
  documentId: string
  mayChange: boolean
  className?: string
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const client = useCadClient()
  const { shared, tell } = useSharedModel(projectId, documentId, null)
  const [problem, setProblem] = useState<string | null>(null)
  if (!shared || !projectId) return null

  const copy = async (on: boolean): Promise<void> => {
    setProblem(null)
    try {
      const next = (await client.pause(projectId, shared.id, !on)).find(({ id }) => id === shared.id)
      if (next) tell(next)
    } catch (error) {
      setProblem(problemOf(error))
    }
  }

  return (
    <InspectorGroup className={cn('flex flex-col gap-1 px-3 py-2', className)} data-testid="model-copying">
      {mayChange && isSentHere(shared.standing.copying) && (
        <CopySwitch model={shared.name} on={shared.standing.copying.kind === 'on'} onChange={copy} />
      )}
      <CopyingSentence standing={shared.standing} />
      <Arrival>
        {problem && (
          <p role="alert" className="text-destructive text-sm">
            {t(`problems.${problem}`)}
          </p>
        )}
      </Arrival>
    </InspectorGroup>
  )
}
