import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import type { DrawnVersion } from '@/lib/plan-drawings/wire'

/** A version by the Index it prints, else by its number, or by its file's name where it is another file than the open one. */
export function useVersionName(openDocumentId: string | null): (version: DrawnVersion) => string {
  const t = useTranslations(documentChangesCopy)
  return (version) => {
    if (version.code) return t('chip.index', { index: version.code })
    return version.documentId === openDocumentId ? t('chip.revision', { number: version.number }) : version.filename
  }
}
