'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/i18n'
import { mailTopicsCopy } from '@/i18n/namespaces/mail-topics'

export interface TopicFormValues {
  name: string
  definition: string | null
  tags: string[]
}

export interface TopicFormProps {
  initial?: TopicFormValues
  submitLabel: string
  busy: boolean
  onSubmit: (values: TopicFormValues) => void
  onCancel?: () => void
  testId: string
}

export const tagsOf = (text: string): string[] =>
  text
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '')

export function TopicForm({ initial, submitLabel, busy, onSubmit, onCancel, testId }: TopicFormProps): JSX.Element {
  const t = useTranslations(mailTopicsCopy)
  const [name, setName] = useState(initial?.name ?? '')
  const [definition, setDefinition] = useState(initial?.definition ?? '')
  const [tags, setTags] = useState((initial?.tags ?? []).join(', '))

  return (
    <form
      className="flex flex-col gap-2"
      data-testid={testId}
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim() === '') return
        onSubmit({ name: name.trim(), definition: definition.trim() || null, tags: tagsOf(tags) })
      }}
    >
      <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={t('name')} aria-label={t('name')} maxLength={120} data-testid={`${testId}-name`} />
      <Input
        value={definition}
        onChange={(event) => setDefinition(event.target.value)}
        placeholder={t('definition')}
        aria-label={t('definition')}
        maxLength={300}
        data-testid={`${testId}-definition`}
      />
      <Input value={tags} onChange={(event) => setTags(event.target.value)} placeholder={t('tags')} aria-label={t('tags')} data-testid={`${testId}-tags`} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || name.trim() === ''} data-testid={`${testId}-submit`}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="secondary" onClick={onCancel} data-testid="topic-form-cancel">
            {t('cancel')}
          </Button>
        )}
      </div>
    </form>
  )
}
