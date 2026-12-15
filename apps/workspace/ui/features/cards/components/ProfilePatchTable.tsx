'use client'

import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { PatchPreviewRow } from '@/lib/project-profile/patch-preview'

export function ProfilePatchTable({
  rows,
  showBefore,
}: {
  rows: readonly PatchPreviewRow[]
  showBefore: boolean
}) {
  const t = useTranslations(chatCopy)
  if (rows.length === 0) return null
  return (
    <table className="w-full border-collapse text-sm" data-testid="profile-patch-rows">
      <thead>
        <tr className="border-border text-muted-foreground border-b">
          <th scope="col" className="py-1 pr-2 text-left font-medium">
            {t('profilePatchCard.field')}
          </th>
          {showBefore && (
            <th scope="col" className="p-1 text-left font-medium">
              {t('profilePatchCard.before')}
            </th>
          )}
          <th scope="col" className="pl-2 text-left font-medium">
            {t('profilePatchCard.after')}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} className="border-border border-b">
            <td className="text-foreground py-1 pr-2 font-medium">{row.label}</td>
            {showBefore && <td className="text-muted-foreground p-1">{row.before}</td>}
            <td className="text-foreground pl-2">{row.after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
