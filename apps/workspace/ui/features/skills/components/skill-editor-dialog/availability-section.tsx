import type { Dispatch, JSX, SetStateAction } from 'react'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { useTranslations } from '@/i18n'
import { skillsCopy } from '@/i18n/namespaces/skills'
import type { SkillPersistence } from '../../lib/skill-persistence'

interface SkillAvailabilitySectionProps {
  hidden: boolean
  setHidden: Dispatch<SetStateAction<boolean>>
  enabled: boolean
  setEnabled: Dispatch<SetStateAction<boolean>>
  persistence?: SkillPersistence
}

export function SkillAvailabilitySection({
  hidden,
  setHidden,
  enabled,
  setEnabled,
  persistence,
}: SkillAvailabilitySectionProps): JSX.Element {
  const t = useTranslations(skillsCopy)
  return (
    <section className="border-border flex flex-col gap-4 rounded-xl border p-4">
      <Field orientation="horizontal">
        <div className="flex min-w-0 flex-col gap-0.5">
          <FieldLabel htmlFor="skill-hidden">{t('editor.hiddenLabel')}</FieldLabel>
          <FieldDescription>{t('editor.hiddenHint')}</FieldDescription>
        </div>
        <Switch id="skill-hidden" checked={hidden} onCheckedChange={setHidden} />
      </Field>

      <Field orientation="horizontal">
        <div className="flex min-w-0 flex-col gap-0.5">
          <FieldLabel htmlFor="skill-enabled">
            {persistence?.switchLabels?.label ?? t('editor.enabledLabel')}
          </FieldLabel>
          <FieldDescription>
            {persistence?.switchLabels?.hint ?? t('editor.enabledHint')}
          </FieldDescription>
        </div>
        <Switch id="skill-enabled" checked={enabled} onCheckedChange={setEnabled} />
      </Field>
    </section>
  )
}
