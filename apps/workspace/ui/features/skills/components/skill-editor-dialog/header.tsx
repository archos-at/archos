import type { JSX } from 'react'
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { skillsCopy } from '@/i18n/namespaces/skills'

export function SkillEditorHeader({ isEdit }: { isEdit: boolean }): JSX.Element {
  const t = useTranslations(skillsCopy)
  return (
    <DialogHeader className="border-border shrink-0 border-b px-6 pt-6 pb-5 pr-14">
      <DialogTitle>{t(isEdit ? 'editor.editTitle' : 'editor.createTitle')}</DialogTitle>
      <DialogDescription>{t(isEdit ? 'editor.editSubtitle' : 'editor.createSubtitle')}</DialogDescription>
    </DialogHeader>
  )
}
