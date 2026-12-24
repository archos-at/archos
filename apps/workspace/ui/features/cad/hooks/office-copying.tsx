'use client'

import { createContext, useCallback, useContext, useMemo, useState, type JSX, type ReactNode } from 'react'
import { toast } from 'sonner'
import { saveModelSharing } from '@/adapters/api/model-states-client'
import { Switch } from '@/components/ui/switch'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatMomentNamingToday } from '@/lib/format'
import type { ModelSharingChoice, ModelSharingStanding } from '@/lib/organizations/organization-wire'

/** Whether the office copies its models into their projects: one decision, told the same in every place on the page that shows it. */
export interface OfficeCopying {
  on: boolean
  choice: ModelSharingChoice
  canEdit: boolean
  saving: boolean
  /** Counts the saves, so that what shows their effect can look again. */
  saved: number
  decide: (on: boolean) => Promise<void>
}

const OfficeCopyingContext = createContext<OfficeCopying | null>(null)

export function OfficeCopyingProvider({
  initial,
  canEdit,
  save = saveModelSharing,
  children,
}: {
  initial: ModelSharingStanding
  canEdit: boolean
  save?: (on: boolean) => Promise<ModelSharingStanding>
  children: ReactNode
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const [standing, setStanding] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(0)

  const decide = useCallback(
    async (next: boolean): Promise<void> => {
      const before = standing
      setStanding({ on: next, choice: { kind: 'recorded', at: new Date().toISOString(), by: null } })
      setSaving(true)
      try {
        setStanding(await save(next))
        setSaved((count) => count + 1)
        toast.success(t('office.copies.saved'))
      } catch {
        setStanding(before)
        toast.error(t('office.copies.saveFailed'))
      } finally {
        setSaving(false)
      }
    },
    [save, standing, t]
  )

  const value = useMemo(() => ({ ...standing, canEdit, saving, saved, decide }), [standing, canEdit, saving, saved, decide])
  return <OfficeCopyingContext.Provider value={value}>{children}</OfficeCopyingContext.Provider>
}

export function useOfficeCopying(): OfficeCopying {
  const copying = useContext(OfficeCopyingContext)
  if (!copying) throw new Error('useOfficeCopying needs an OfficeCopyingProvider around it')
  return copying
}

/** The office's switch, wherever it stands; every one of them shows and changes the same decision. */
export function OfficeCopyingSwitch({ id }: { id: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { on, canEdit, saving, decide } = useOfficeCopying()
  return (
    <Switch
      id={id}
      checked={on}
      onCheckedChange={(next) => void decide(next)}
      disabled={!canEdit || saving}
      aria-label={t('office.copies.switch')}
    />
  )
}

export function OfficeCopyingChoice({ className }: { className?: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { on, choice } = useOfficeCopying()
  const state = on ? 'on' : 'off'
  const said =
    choice.kind === 'default'
      ? t('office.copies.choice.byDefault')
      : choice.kind === 'unrecorded'
        ? t(`office.copies.choice.${state}Unrecorded`)
        : t(choice.by ? `office.copies.choice.${state}SinceBy` : `office.copies.choice.${state}Since`, { time: formatMomentNamingToday(choice.at, locale), name: choice.by ?? '' })
  return (
    <span className={className} data-testid="office-copying-choice">
      {said}
    </span>
  )
}
