'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Brain, Lock, Pencil, Pin, PinOff, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Arrival } from '@/components/motion/height-arrival'
import { ApiRequestError } from '@/adapters/api/api-error'
import {
  addPersonalMemoryNote,
  clearPersonalMemory,
  listPersonalMemory,
  removePersonalMemoryNote,
  updatePersonalMemoryNote,
  type PersonalMemoryNote,
} from '@/adapters/api/personal-memory-client'
import {
  MemoryListSkeleton,
  MemoryNoteAction,
  MemoryNoteActions,
  MemoryNoteEditor,
  MemoryNoteItem,
  MemoryNoteText,
  useNoteEscape,
} from '@/components/memory/memory-note-parts'
import { TopicFolders } from '@/components/memory/topic-folders'
import { TopicPicker } from '@/components/memory/topic-picker'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { FactLine } from '@/components/ui/fact-line'
import { Field, FieldLabel } from '@/components/ui/field'
import { ItemContent } from '@/components/ui/item'
import { LoadError } from '@/components/ui/load-error'
import { NoteMeta } from '@/components/ui/note-list'
import { RaisedCard, RaisedCardBody } from '@/components/ui/raised-card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { TimeAgo } from '@/components/ui/time-ago'
import { useLocale, useTranslations } from '@/i18n'
import { memoryTopicsCopy } from '@/i18n/namespaces/memory-topics'
import { personalMemoryCopy } from '@/i18n/namespaces/personal-memory'
import { useMemoryKindLabels } from '@/components/memory/memory-kinds'
import { collectPages } from '@/lib/api/offset-page'
import { summarizeTopics } from '@/lib/memory-topics/topic'
import { noteRefusalKind, type NoteRefusalKind } from '@/lib/knowledge/note-refusal'
import {
  PERSONAL_MEMORY_KINDS,
  PERSONAL_MEMORY_MAX_CONTENT_CHARS,
  type PersonalMemoryKind,
} from '@/lib/personal-memory/vocabulary'
import { PersonalNoteTopicMove, PersonalTopicActions } from './personal-topic-actions'

function inServerOrder(notes: PersonalMemoryNote[]): PersonalMemoryNote[] {
  return [...notes].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id)
  )
}

const isConflict = (error: unknown): boolean => error instanceof ApiRequestError && error.status === 409

const refusedKind = (error: unknown): NoteRefusalKind | null =>
  error instanceof ApiRequestError && error.status === 400 ? noteRefusalKind(error.details) : null

export function PersonalMemoryPanel(): JSX.Element {
  const t = useTranslations(personalMemoryCopy)
  const topicCopy = useTranslations(memoryTopicsCopy)
  const kindLabels = useMemoryKindLabels()
  const { locale } = useLocale()
  const [notes, setNotes] = useState<PersonalMemoryNote[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [editError, setEditError] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [confirmingClear, setConfirmingClear] = useState(false)
  const [clearing, setClearing] = useState(false)

  const [adding, setAdding] = useState(false)
  const [addKind, setAddKind] = useState<PersonalMemoryKind>('preference')
  const [addContent, setAddContent] = useState('')
  const [addTopic, setAddTopic] = useState<string | null>(null)
  const [addBusy, setAddBusy] = useState(false)

  const load = useCallback(async (signal: { cancelled: boolean }): Promise<void> => {
    setLoadFailed(false)
    try {
      const all = await collectPages<PersonalMemoryNote>((cursor) => listPersonalMemory({ limit: 200, cursor }))
      if (!signal.cancelled) setNotes(all)
    } catch {
      if (!signal.cancelled) setLoadFailed(true)
    }
  }, [])

  useEffect(() => {
    const signal = { cancelled: false }
    void load(signal)
    return () => {
      signal.cancelled = true
    }
  }, [load])

  const topics = useMemo(() => summarizeTopics(notes ?? []), [notes])
  const topicNames = useMemo(() => topics.map((topic) => topic.name), [topics])
  const reload = useCallback((): void => void load({ cancelled: false }), [load])

  const saveFailure = (error: unknown): string => {
    const kind = refusedKind(error)
    return kind ? t(`refused.${kind}`) : t('errors.saveFailed')
  }

  const keep = (note: PersonalMemoryNote): void => {
    setNotes((previous) => inServerOrder([note, ...(previous ?? []).filter((existing) => existing.id !== note.id)]))
  }

  const closeAdd = (): void => {
    setAdding(false)
    setAddContent('')
    setAddTopic(null)
  }

  const addEscape = useNoteEscape(addContent.trim() !== '', closeAdd)

  const submitAdd = async (): Promise<void> => {
    const content = addContent.trim()
    if (!content) return
    setAddBusy(true)
    try {
      const { item, created } = await addPersonalMemoryNote({ kind: addKind, content, topic: addTopic })
      keep(item)
      closeAdd()
      toast.success(t(created ? 'added' : 'alreadyKept'))
    } catch (error) {
      toast.error(saveFailure(error))
    } finally {
      setAddBusy(false)
    }
  }

  const togglePin = async (note: PersonalMemoryNote): Promise<void> => {
    setBusyId(note.id)
    try {
      const { item } = await updatePersonalMemoryNote(note.id, { pinned: !note.pinned })
      keep(item)
      toast.success(t(item.pinned ? 'pinnedNote' : 'unpinnedNote'))
    } catch {
      toast.error(t('errors.saveFailed'))
    } finally {
      setBusyId(null)
    }
  }

  const startEdit = (note: PersonalMemoryNote): void => {
    setEditingId(note.id)
    setEditDraft(note.content)
    setEditError(null)
  }

  const submitEdit = async (note: PersonalMemoryNote): Promise<void> => {
    const content = editDraft.trim()
    if (!content) return
    setBusyId(note.id)
    setEditError(null)
    try {
      const { item } = await updatePersonalMemoryNote(note.id, { content })
      keep(item)
      setEditingId(null)
      toast.success(t('updated'))
    } catch (error) {
      setEditError(isConflict(error) ? t('errors.conflict') : saveFailure(error))
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (noteId: string): Promise<void> => {
    setBusyId(noteId)
    try {
      await removePersonalMemoryNote(noteId)
      setNotes((previous) => (previous ? previous.filter((note) => note.id !== noteId) : previous))
      toast.success(t('removed'))
    } catch {
      toast.error(t('errors.removeFailed'))
    } finally {
      setBusyId(null)
      setRemovingId(null)
    }
  }

  const clear = async (): Promise<void> => {
    setClearing(true)
    try {
      const { removed } = await clearPersonalMemory()
      setNotes([])
      setEditingId(null)
      toast.success(t('removedAll', { count: removed }))
    } catch {
      toast.error(t('errors.removeAllFailed'))
    } finally {
      setClearing(false)
      setConfirmingClear(false)
    }
  }

  const renderNote = (note: PersonalMemoryNote): JSX.Element => {
    const busy = busyId === note.id
    const isEditing = editingId === note.id
    return (
      <MemoryNoteItem data-testid="personal-memory-note">
        <ItemContent>
          {isEditing ? (
            <div className="animate-arrive">
              <MemoryNoteEditor
                id={`personal-memory-edit-${note.id}`}
                label={t('editLabel')}
                value={editDraft}
                onChange={(value) => {
                  setEditDraft(value)
                  setEditError(null)
                }}
                onSave={() => void submitEdit(note)}
                onCancel={() => setEditingId(null)}
                busy={busy}
                saveLabel={t('save')}
                cancelLabel={t('cancel')}
                error={editError}
                maxLength={PERSONAL_MEMORY_MAX_CONTENT_CHARS}
              />
            </div>
          ) : (
            <>
              <MemoryNoteText pinned={note.pinned} pinnedLabel={t('pinned')}>
                {note.content}
              </MemoryNoteText>
              <div className="text-muted-foreground mt-1 text-xs">
                <NoteMeta
                  parts={[
                    kindLabels.kind(note.kind),
                    t(`provenance.${note.provenanceType}`),
                    <TimeAgo key="when" date={note.updatedAt} locale={locale} short />,
                  ]}
                />
              </div>
            </>
          )}
        </ItemContent>

        {!isEditing && (
          <MemoryNoteActions>
            <PersonalNoteTopicMove item={note} topics={topicNames} onChanged={reload} />
            <MemoryNoteAction
              icon={note.pinned ? PinOff : Pin}
              label={note.pinned ? t('unpin') : t('pin')}
              title={note.pinned ? t('unpinTitle') : t('pinTitle')}
              onClick={() => void togglePin(note)}
              attr="memory-personal-pin"
              disabled={busy}
            />
            <MemoryNoteAction
              icon={Pencil}
              label={t('edit')}
              title={t('edit')}
              onClick={() => startEdit(note)}
              attr="memory-personal-edit"
              disabled={busy}
            />
            <MemoryNoteAction
              icon={Trash2}
              label={t('remove')}
              title={t('removeTitle')}
              onClick={() => setRemovingId(note.id)}
              attr="memory-personal-delete"
              disabled={busy}
              destructive
            />
          </MemoryNoteActions>
        )}
      </MemoryNoteItem>
    )
  }

  const renderTopicActions = (topic: string | null): JSX.Element | null => {
    if (topic === null) return null
    const count = topics.find((entry) => entry.name === topic)?.count ?? 0
    return <PersonalTopicActions topic={topic} count={count} topics={topicNames} onChanged={reload} />
  }

  return (
    <section className="min-w-0 space-y-4" data-testid="personal-memory-panel">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <FactLine icon={Lock} tone="default" className="min-w-0 flex-1 basis-56 text-sm phone:basis-full" testId="personal-memory-audience">
          {t('audience')}
        </FactLine>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setAdding(true)}
          data-attr="memory-personal-add"
          className={adding ? 'pointer-events-none invisible' : undefined}
          tabIndex={adding ? -1 : undefined}
          aria-hidden={adding || undefined}
        >
          <Plus className="size-4" aria-hidden />
          {t('add')}
        </Button>
      </div>

      <Arrival>
        {adding && (
          <RaisedCard>
            <RaisedCardBody className="space-y-3 p-4">
              <Field>
                <FieldLabel htmlFor="personal-memory-add-kind">{t('kindLabel')}</FieldLabel>
                <Select value={addKind} onValueChange={(value) => setAddKind(value as PersonalMemoryKind)}>
                  <SelectTrigger id="personal-memory-add-kind" className="w-52">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PERSONAL_MEMORY_KINDS.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {kindLabels.kind(kind)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="personal-memory-add-content">{t('contentLabel')}</FieldLabel>
                <Textarea
                  id="personal-memory-add-content"
                  value={addContent}
                  onChange={(event) => setAddContent(event.target.value)}
                  onKeyDown={addEscape.onKeyDown}
                  onCommit={addBusy ? undefined : () => void submitAdd()}
                  placeholder={t('addPlaceholder')}
                  maxLength={PERSONAL_MEMORY_MAX_CONTENT_CHARS}
                  rows={2}
                  autoFocus
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="personal-memory-add-topic">{topicCopy('filterLabel')}</FieldLabel>
                <TopicPicker
                  id="personal-memory-add-topic"
                  topics={topicNames}
                  value={addTopic}
                  onChange={setAddTopic}
                  disabled={addBusy}
                />
              </Field>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={closeAdd} disabled={addBusy}>
                  {t('cancel')}
                </Button>
                <Button size="sm" onClick={() => void submitAdd()} disabled={addBusy || addContent.trim().length === 0} data-attr="memory-personal-add-save">
                  {t('addSubmit')}
                </Button>
              </div>
              {addEscape.question}
            </RaisedCardBody>
          </RaisedCard>
        )}
      </Arrival>

      {loadFailed && (
        <LoadError
          title={t('errors.loadTitle')}
          description={t('errors.loadDescription')}
          onRetry={() => load({ cancelled: false })}
        />
      )}

      {!loadFailed && notes === null && <MemoryListSkeleton />}

      {!loadFailed && notes !== null && notes.length === 0 && (
        <EmptyState icon={Brain} title={t('emptyTitle')} description={t('emptyDescription')} className="animate-arrive" />
      )}

      {!loadFailed && notes !== null && notes.length > 0 && (
        <div className="animate-arrive">
          <TopicFolders items={notes} topics={topics} renderItem={renderNote} renderTopicActions={renderTopicActions} />
        </div>
      )}

      {/* Under the list it empties, and quiet: tonal like „Notiz hinzufügen“, its
          glyph in red. The confirmation is where the red press is, with the
          number of notes and that it cannot be undone. */}
      {!loadFailed && notes !== null && notes.length > 0 && (
        <div className="flex justify-end">
          <Button variant="secondary" size="sm" onClick={() => setConfirmingClear(true)} disabled={clearing} data-attr="memory-personal-clear">
            <Trash2 className="text-destructive size-4" aria-hidden />
            {t('removeAll')}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={removingId !== null}
        onOpenChange={(open) => {
          if (!open) setRemovingId(null)
        }}
        tone="destructive"
        title={t('removeConfirmTitle')}
        description={t('removeConfirmDescription')}
        confirmLabel={t('remove')}
        cancelLabel={t('cancel')}
        pending={removingId !== null && busyId === removingId}
        onConfirm={() => {
          if (removingId) return remove(removingId)
        }}
      />

      <ConfirmDialog
        open={confirmingClear}
        onOpenChange={(open) => {
          if (!open) setConfirmingClear(false)
        }}
        tone="destructive"
        title={t('removeAllConfirmTitle')}
        description={t('removeAllConfirmDescription', { count: notes?.length ?? 0 })}
        confirmLabel={t('removeAll')}
        cancelLabel={t('cancel')}
        pending={clearing}
        onConfirm={clear}
      />
    </section>
  )
}
