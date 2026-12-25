import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { isTextFileName } from '@/lib/documents/text-file-name'
import { useCurrentProject } from '@/features/projects/lib/current-project'
import { documentClauses, documentPages, refHost, type CitedDocument } from '../lib/citations'
import { isPrecedent } from '../lib/precedent'
import { useChatStore } from '../store'

export const useClosedProjectNote = (): ((doc: CitedDocument) => string | null) => {
  const tProjects = useTranslations(projectsCopy)
  const current = useCurrentProject()
  return (doc) => {
    if (doc.kind !== 'project') return null
    if (doc.project) return doc.project.status === 'closed' ? tProjects('lifecycle.fileChipNoName') : null
    return current?.status === 'closed' ? tProjects('lifecycle.fileChip', { name: current.name }) : null
  }
}

const usePrecedentNote = (): ((doc: CitedDocument) => string | null) => {
  const t = useTranslations(chatCopy)
  const chatProjectId = useChatStore((s) => s.projectId)
  return (doc) => {
    if (!doc.project || !isPrecedent(doc, chatProjectId)) return null
    const { name, status, federalStateNote } = doc.project
    const named = t('answerSources.precedentProject', {
      name,
      status: t(`answerSources.projectStatus.${status}`),
    })
    return federalStateNote ? `${named} · ${federalStateNote}` : named
  }
}

export const useSourceMeta = (): ((doc: CitedDocument) => string | undefined) => {
  const t = useTranslations(chatCopy)
  const closedNoteFor = useClosedProjectNote()
  const precedentNoteFor = usePrecedentNote()
  const clausesOf = (doc: CitedDocument): string | undefined => {
    const clauses = isTextFileName(doc.fileName) ? documentClauses(doc) : []
    return clauses.length > 0 ? t('answerSources.clause', { clause: clauses.join(', ') }) : undefined
  }
  return (doc) => {
    const pages = documentPages(doc)
    const base =
      pages.length === 1
        ? t('answerSources.page', { page: pages[0]! })
        : pages.length > 1
          ? t('answerSources.pages', { pages: pages.join(', ') })
          : clausesOf(doc) ?? refHost({ document: doc })
    const note = precedentNoteFor(doc) ?? closedNoteFor(doc)
    if (!note) return base
    return base ? `${base} · ${note}` : note
  }
}
