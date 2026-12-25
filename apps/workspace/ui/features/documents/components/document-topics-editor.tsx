'use client'

import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { MAX_TOPICS, MAX_TOPIC_LENGTH } from '@/lib/documents/tag-vocabulary'
import { DocumentChipsEditor } from './document-chips-editor'

const MAX_TOPIC_WORDS = 3

function normalizeTopicInput(raw: string): string | null {
  const term = raw.replace(/ /g, ' ').split(/\s+/).filter(Boolean).join(' ').replace(/^[ .,;:\-–—"'„“]+|[ .,;:\-–—"'„“]+$/g, '')
  if (!term || term.length > MAX_TOPIC_LENGTH || term.split(' ').length > MAX_TOPIC_WORDS) return null
  return /\p{L}/u.test(term) ? term : null
}

export function DocumentTopicsEditor({
  fileId,
  tags,
  initialTopics,
  onSaved,
}: {
  fileId: string
  tags: readonly string[]
  initialTopics: readonly string[]
  onSaved?: (fileId: string, topics: string[]) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <DocumentChipsEditor
      key={fileId}
      documentId={fileId}
      heading={t('preview.reading.topics')}
      initial={initialTopics}
      max={MAX_TOPICS}
      resolve={normalizeTopicInput}
      changeOf={(topics) => ({ tags, topics })}
      onSaved={onSaved}
      saveError={t('preview.reading.topicsSaveError')}
      placeholder={t('preview.reading.addTopic')}
      addLabel={t('preview.reading.addTopic')}
      inputClassName="w-32 pointer-coarse:w-40"
      maxLength={MAX_TOPIC_LENGTH}
      keepsUnresolved
    />
  )
}
