'use client'

import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { DISCIPLINE_TAGS, DOCUMENT_TYPE_TAGS, MAX_TAGS, tagLabel } from '@/lib/documents/tag-vocabulary'
import { DocumentChipsEditor, type ChipsField } from './document-chips-editor'

const ALL_VOCABULARY_TAGS: readonly string[] = [...DOCUMENT_TYPE_TAGS, ...DISCIPLINE_TAGS]

export function DocumentTagsEditor({
  fileId,
  initialTags,
  onTagsUpdated,
  readOnly = false,
}: {
  fileId: string
  initialTags: string[]
  onTagsUpdated?: (fileId: string, tags: string[]) => void
  readOnly?: boolean
}) {
  const t = useTranslations(filesCopy)
  const labelOf = (tag: string): string => tagLabel(tag, t)

  const matching = (text: string, tags: readonly string[]): string[] => {
    const q = text.trim().toLowerCase()
    return ALL_VOCABULARY_TAGS.filter(
      (tag) => !tags.includes(tag) && (labelOf(tag).toLowerCase().includes(q) || tag.toLowerCase().includes(q))
    )
  }

  const resolve = (text: string, tags: readonly string[]): string | null => {
    const q = text.trim().toLowerCase()
    if (!q) return null
    const found = matching(text, tags)
    const exact = found.find((tag) => labelOf(tag).toLowerCase() === q || tag.toLowerCase() === q)
    return exact ?? (found.length === 1 ? found[0] : null)
  }

  const vocabulary = ({ text, items, saving, add }: ChipsField) => {
    const suggestions = matching(text, items)
    if (suggestions.length === 0) {
      return text.trim() === '' ? null : <p className="text-muted-foreground text-xs">{t('preview.noTagMatch')}</p>
    }
    return (
      <div className="flex flex-wrap gap-1" role="group" aria-label={t('preview.suggestionsLabel')}>
        {suggestions.map((tag) => (
          <button data-attr="files-add-tag"
            key={tag}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => add(tag)}
            disabled={saving}
            className="border-border text-muted-foreground duration-snap hover:bg-hover hover:text-foreground focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:px-3.5 inline-flex items-center rounded-control border bg-transparent px-2 py-0.5 text-xs font-medium transition-colors ease-out focus-visible:ring-2 disabled:opacity-50 motion-reduce:transition-none"
          >
            {labelOf(tag)}
          </button>
        ))}
      </div>
    )
  }

  return (
    <DocumentChipsEditor
      key={fileId}
      documentId={fileId}
      heading={t('preview.tags')}
      initial={initialTags}
      max={MAX_TAGS}
      labelOf={labelOf}
      resolve={resolve}
      changeOf={(tags) => ({ tags })}
      onSaved={onTagsUpdated}
      saveError={t('preview.tagsSaveError')}
      placeholder={t('preview.addTagPlaceholder')}
      addLabel={t('preview.addTagLabel')}
      inputClassName="w-28 pointer-coarse:w-36"
      readOnly={readOnly}
      emptyText={t('preview.noTags')}
      whileTyping={vocabulary}
    />
  )
}
