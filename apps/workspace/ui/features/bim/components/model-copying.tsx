'use client'

import { useState, type JSX } from 'react'
import { InspectorGroup } from '@/components/ui/inspector-group'
import { CopySwitch, CopyingSentence, problemOf, useCadClient } from '@/features/cad'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import { cn } from '@/lib/utils'
import { useSharedModel } from '../hooks/use-shared-model'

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
  const found = useSharedModel(projectId, documentId, null)
  const [changed, setChanged] = useState<CadSharedModelView | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const shared = changed?.documentId === documentId ? changed : found
  if (!shared || !projectId) return null

  const copy = async (on: boolean): Promise<void> => {
    setProblem(null)
    try {
      const models = await client.pause(projectId, shared.id, !on)
      setChanged(models.find(({ id }) => id === shared.id) ?? null)
    } catch (error) {
      setProblem(problemOf(error))
    }
  }

  return (
    <InspectorGroup className={cn('flex flex-col gap-1 px-3 py-2', className)} data-testid="model-copying">
      {mayChange && shared.sharing !== 'off' && <CopySwitch model={shared.name} on={shared.sharing === 'on'} onChange={copy} />}
      <CopyingSentence shared={shared} />
      {problem && (
        <p role="alert" className="text-destructive text-sm">
          {t(`problems.${problem}`)}
        </p>
      )}
    </InspectorGroup>
  )
}
