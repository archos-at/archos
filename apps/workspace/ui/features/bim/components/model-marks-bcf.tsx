'use client'

import { useRef, useState, type JSX } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { AnnotationRequestError } from '@/lib/annotations/client'
import type { BcfImportResult } from '@/lib/annotations/bcf-import-wire'
import { downloadFetched } from '@/lib/browser-download'
import type { ModelMarks } from '../hooks/use-model-marks'
import {
  bcfExportHref,
  exportCounts,
  importBcf,
  importNotes,
  importTally,
  type BcfScopeChoice,
  type BcfVersionChoice,
} from '../lib/bcf-client'

type Translate = ReturnType<typeof useTranslations>

const keepOpen = (event: Event) => event.preventDefault()

function importedText(
  t: Translate,
  result: BcfImportResult
): { title: string; description: JSX.Element | undefined } {
  const tally = importTally(result)
  const title =
    tally.length === 0
      ? t('marks.bcf.nothing')
      : t('marks.bcf.imported', {
          tally: tally.map(({ kind, count }) => t(`marks.bcf.tally.${kind}`, { count })).join(', '),
        })
  const withoutView = result.topics.filter((topic) => topic.reason === 'no_view').length
  const lines = [
    result.otherModel ? t('marks.bcf.otherModel') : null,
    withoutView === 1
      ? t('marks.bcf.noViewOne')
      : withoutView > 1
        ? t('marks.bcf.noView', { count: withoutView })
        : null,
    ...importNotes(result).map(({ line, numbers }) =>
      t(`marks.bcf.notes.${line}`, { numbers: numbers.map((number) => `#${number}`).join(', ') })
    ),
  ].filter((line): line is string => line !== null)
  const description =
    lines.length > 0 ? (
      <ul className="mt-1 space-y-1" data-testid="marks-bcf-import-notes">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    ) : undefined
  return { title, description }
}

function importFailure(t: Translate, error: unknown): string {
  if (error instanceof AnnotationRequestError && error.reason === 'model-not-ready')
    return t('marks.bcf.notReady')
  if (error instanceof AnnotationRequestError && (error.status === 422 || error.status === 413))
    return t('marks.bcf.importRefused')
  return t('marks.bcf.importFailed')
}

/** Download the model's annotations as a BCF file, or bring a BCF file's topics in. */
export function ModelMarksBcf({ marks }: { marks: ModelMarks }): JSX.Element | null {
  const t = useTranslations(bimCopy)
  const [scope, setScope] = useState<BcfScopeChoice>('open')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const documentId = marks.documentId
  if (!documentId) return null
  const going = exportCounts(marks.marks)
  const hasMarks = going.all > 0
  const canImport = marks.review.canAnnotate
  if (!hasMarks && !canImport) return null

  const download = async (version: BcfVersionChoice): Promise<void> => {
    setBusy(true)
    const result = await downloadFetched(
      bcfExportHref(documentId, version, scope),
      'annotations.bcfzip'
    )
    setBusy(false)
    if (!result.saved) toast.error(t('marks.bcf.exportFailed'))
  }

  const bringIn = async (file: File): Promise<void> => {
    setBusy(true)
    const pending = toast.loading(t('marks.bcf.importing'))
    try {
      const result = await importBcf(documentId, file)
      const { title, description } = importedText(t, result)
      toast.success(title, { id: pending, description, duration: description ? 12_000 : 6_000 })
      marks.review.retry()
    } catch (error) {
      toast.error(importFailure(t, error), { id: pending })
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5"
            disabled={busy}
            aria-label={t('marks.bcf.menuLabel')}
            data-testid="marks-bcf"
            data-attr="model-marks-bcf"
          >
            <ArrowLeftRight className="size-3.5" aria-hidden />
            {t('marks.bcf.menu')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          {hasMarks && (
            <>
              <DropdownMenuLabel>{t('marks.bcf.download')}</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={scope}
                onValueChange={(value) => setScope(value as BcfScopeChoice)}
              >
                <DropdownMenuRadioItem
                  value="open"
                  onSelect={keepOpen}
                  data-testid="marks-bcf-scope-open"
                >
                  {t('marks.bcf.scopeOpen', { count: going.open })}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem
                  value="all"
                  onSelect={keepOpen}
                  data-testid="marks-bcf-scope-all"
                >
                  {t('marks.bcf.scopeAll', { count: going.all })}
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              {going[scope] === 0 && (
                <p className="text-muted-foreground px-2 py-1 text-xs" data-testid="marks-bcf-scope-empty">
                  {t('marks.bcf.scopeEmpty')}
                </p>
              )}
              <DropdownMenuItem
                disabled={going[scope] === 0}
                onSelect={() => void download('2.1')}
                data-testid="marks-bcf-export-2.1"
                data-attr="model-marks-bcf-export"
              >
                {t('marks.bcf.download21')}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={going[scope] === 0}
                onSelect={() => void download('3.0')}
                data-testid="marks-bcf-export-3.0"
                data-attr="model-marks-bcf-export"
              >
                {t('marks.bcf.download30')}
              </DropdownMenuItem>
            </>
          )}
          {hasMarks && canImport && <DropdownMenuSeparator />}
          {canImport && (
            <DropdownMenuItem
              onSelect={() => input.current?.click()}
              data-testid="marks-bcf-import"
              data-attr="model-marks-bcf-import"
            >
              {t('marks.bcf.import')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {canImport && (
        <input
          ref={input}
          type="file"
          accept=".bcfzip,.bcf,.zip"
          className="hidden"
          data-testid="marks-bcf-file"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void bringIn(file)
          }}
        />
      )}
    </>
  )
}
