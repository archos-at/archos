'use client'

import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { FilePlus2 } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { LoadError } from '@/components/ui/load-error'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { platformCopy } from '@/i18n/namespaces/platform'
import { type AddDocumentResult, type CountryWorkView, keyPart } from '@/lib/base-knowledge/platform/document-add-wire'
import { KNOWLEDGE_WORK_KINDS } from '@/lib/base-knowledge/wire/vocab'
import { addDocument, type DocumentToAdd } from './add-document-request'
import { Picker } from './picker'
import { usePlatformJson } from './use-platform-json'

const NEW = '+new'
const TEXT_KEYS = ['url', 'publishedAt', 'titleText', 'title', 'designation', 'label', 'inForceFrom'] as const
type TextKey = (typeof TEXT_KEYS)[number]
const EMPTY = {
  from: 'url',
  file: null as File | null,
  named: '',
  workKey: '',
  kind: 'statute',
  ...(Object.fromEntries(TEXT_KEYS.map((key) => [key, ''])) as Record<TextKey, string>),
}
type Draft = typeof EMPTY

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

export function guessFromName(name: string, works: readonly CountryWorkView[]): { workKey: string | null; label: string | null; title: string } {
  const stem = decoded(name.split(/[?#]/)[0].split('/').pop() ?? '').replace(/\.pdf$/i, '')
  const slug = keyPart(stem, 200)
  const label = /(\d{4}-\d{2}-\d{2})/.exec(stem)?.[1] ?? /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(stem)?.[1] ?? null
  const named = works
    .map((work) => ({ work, part: keyPart(work.designation ?? work.title, 200) }))
    .filter(({ part }) => part.length > 0 && slug.includes(part))
    .sort((a, b) => b.part.length - a.part.length)[0]
  return { workKey: named?.work.workKey ?? null, label, title: stem.replace(/[_-]+/g, ' ').trim() }
}

function prefilled(draft: Draft, works: readonly CountryWorkView[] | null): Draft {
  if (!draft.named) return draft
  const guess = guessFromName(draft.named, works ?? [])
  const workKey = draft.workKey || guess.workKey || (works?.length === 0 ? NEW : '')
  return { ...draft, workKey, title: draft.title || (workKey === NEW ? guess.title : ''), label: draft.label || (guess.label ?? '') }
}

function documentOf(draft: Draft): DocumentToAdd {
  const { label, inForceFrom } = draft
  const work = draft.workKey === NEW ? { title: draft.title, designation: draft.designation || null, kind: draft.kind } : { workKey: draft.workKey }
  const upload = draft.from === 'upload' && draft.file ? { file: draft.file, titleText: draft.titleText } : null
  return { work, label, inForceFrom, url: upload ? draft.publishedAt : draft.url, upload }
}

function complete(draft: Draft): boolean {
  const source = draft.from === 'url' ? draft.url.trim() !== '' : draft.file !== null && draft.publishedAt.trim() !== '' && draft.titleText.trim() !== ''
  return source && draft.workKey !== '' && (draft.workKey !== NEW || draft.title.trim() !== '') && draft.label.trim() !== ''
}

export function AddDocumentDialog(props: {
  countryId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdded: () => void
  onReview: (changeRequestId: string) => void
}): JSX.Element {
  const { countryId, open, onAdded, onReview } = props
  const t = useTranslations(platformCopy)
  const works = usePlatformJson<{ works: CountryWorkView[] }>(open ? `/api/platform/knowledge/countries/${countryId}/works` : null)
  const known = works.load.state === 'ready' ? works.load.value.works : null
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<AddDocumentResult | null>(null)
  const set = (patch: Partial<Draft>): void => setDraft((current) => ({ ...current, ...patch }))
  const a = (key: string): string => t(`countryPages.addDocument.${key}`)

  useEffect(() => {
    if (known) setDraft((current) => prefilled(current, known))
  }, [known])

  const field = (key: TextKey, type = 'text', why?: string): JSX.Element => {
    const control = { id: `add-document-${key}`, value: draft[key], onChange: (event: { target: { value: string } }) => set({ [key]: event.target.value }) }
    const leave = key === 'url' ? () => (draft.url ? setDraft((current) => prefilled({ ...current, named: current.url }, known)) : null) : undefined
    return (
      <Field>
        <FieldLabel htmlFor={control.id}>{a(key === 'title' ? 'workTitle' : key)}</FieldLabel>
        {key === 'titleText' ? (
          <Textarea rows={3} {...control} />
        ) : (
          <Input type={type} placeholder={type === 'url' ? 'https://' : undefined} onBlur={leave} {...control} />
        )}
        {why ? <FieldDescription>{a(why)}</FieldDescription> : null}
      </Field>
    )
  }

  const close = (next: boolean): void => {
    props.onOpenChange(next)
    if (next) return
    setDraft(EMPTY)
    setDone(null)
    setError(null)
  }

  const guard = useUnsavedEditGuard({ dirty: !busy && done === null && Object.entries(draft).some(([key, value]) => value !== EMPTY[key as keyof Draft]), onOpenChange: close })

  const pickFile = (file: File | null): void => {
    const pdf = !file || file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
    setError(pdf ? null : a('errors.NOT_A_PDF'))
    if (pdf) setDraft((current) => (file ? prefilled({ ...current, file, named: file.name }, known) : { ...current, file: null }))
  }

  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const answer = await addDocument(countryId, documentOf(draft), t)
    setBusy(false)
    if ('refused' in answer) return setError(answer.refused)
    setDone(answer.added)
    onAdded()
  }

  return (
    <>
      <Dialog open={open} onOpenChange={guard.onOpenChange}>
        <DialogContent
          fullScreenOnMobile
          className="max-h-[85dvh] overflow-y-auto sm:max-w-xl"
          data-testid="add-document-dialog"
          closeLabel={t('countryKnowledge.close')}
        >
          <DialogHeader className="text-left">
            <DialogTitle>{a('title')}</DialogTitle>
            <DialogDescription>{a('description')}</DialogDescription>
          </DialogHeader>
          {done ? (
            <div className="arrives flex flex-col gap-4" data-testid="add-document-done">
              <p className="text-sm">
                {t(done.opened ? 'countryPages.addDocument.doneOpened' : 'countryPages.addDocument.doneAdded', { title: done.changeRequestTitle })}
              </p>
              <DialogFooter>
                <Button variant="secondary" onClick={() => close(false)}>
                  {t('countryKnowledge.close')}
                </Button>
                <Button onClick={() => (close(false), onReview(done.changeRequestId))}>{a('reviewNow')}</Button>
              </DialogFooter>
            </div>
          ) : (
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault()
                if (!busy && complete(draft)) void submit()
              }}
            >
              <FieldGroup>
                <Field>
                  <FieldLabel>{a('from')}</FieldLabel>
                  <ToggleGroup type="single" size="sm" segmented value={draft.from} onValueChange={(from) => (from ? set({ from }) : null)}>
                    <ToggleGroupItem value="url">{a('fromUrl')}</ToggleGroupItem>
                    <ToggleGroupItem value="upload">{a('fromUpload')}</ToggleGroupItem>
                  </ToggleGroup>
                </Field>
                {draft.from === 'url' ? (
                  field('url', 'url', 'urlWhy')
                ) : (
                  <>
                    <Field>
                      <FieldLabel htmlFor="add-document-file">{a('file')}</FieldLabel>
                      <Input id="add-document-file" type="file" accept="application/pdf,.pdf" onChange={(event) => pickFile(event.target.files?.[0] ?? null)} />
                    </Field>
                    {field('publishedAt', 'url')}
                    {field('titleText', 'text', 'titleTextWhy')}
                  </>
                )}
                {works.load.state === 'error' ? (
                  <LoadError title={a('worksError')} onRetry={works.reload} />
                ) : (
                  <Picker
                    label={a('work')}
                    value={draft.workKey}
                    placeholder={a('pickWork')}
                    testId="add-document-work"
                    disabled={known === null}
                    options={[
                      ...(known ?? []).map((work): [string, string] => [work.workKey, work.designation ? `${work.designation} – ${work.title}` : work.title]),
                      [NEW, a('newWork')],
                    ]}
                    onChange={(workKey) => set({ workKey })}
                  />
                )}
                {draft.workKey === NEW ? (
                  <>
                    {field('title')}
                    {field('designation')}
                    <Picker
                      label={a('kind')}
                      why={a('kindWhy')}
                      value={draft.kind}
                      options={KNOWLEDGE_WORK_KINDS.map((kind) => [kind, a(`kinds.${kind}`)])}
                      onChange={(kind) => set({ kind })}
                    />
                  </>
                ) : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  {field('label')}
                  {field('inForceFrom', 'date')}
                </div>
                <Arrival>
                  {error ? <FieldError data-testid="add-document-error">{error}</FieldError> : null}
                </Arrival>
                <DialogFooter>
                  <BusyButton
                    type="submit"
                    busy={busy}
                    busyLabel={a('adding')}
                    icon={<FilePlus2 className="size-3.5" aria-hidden />}
                    disabled={!complete(draft)}
                    data-testid="add-document-submit"
                  >
                    {a('confirm')}
                  </BusyButton>
                </DialogFooter>
              </FieldGroup>
            </form>
          )}
        </DialogContent>
      </Dialog>
      {guard.question}
    </>
  )
}
