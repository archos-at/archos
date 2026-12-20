'use client'

import type { JSX } from 'react'
import { useRef } from 'react'
import { AlertCircle, Download, FileQuestion, Upload } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { platformCopy } from '@/i18n/namespaces/platform'
import { base64ToBytes, formatBytes, type DraftFile } from './skill-folder'

interface SkillFileEditorProps {
  file: DraftFile
  problems: readonly string[]
  canEdit: boolean
  onText: (text: string) => void
  onReplace: (bytes: Uint8Array) => void
}

export function SkillFileProblems({ problems, testId }: { problems: readonly string[]; testId: string }): JSX.Element | null {
  if (problems.length === 0) return null
  return (
    <Alert variant="destructive" data-testid={testId}>
      <AlertCircle aria-hidden />
      <AlertDescription>
        <ul className="flex flex-col gap-1">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  )
}

function download(file: Extract<DraftFile, { kind: 'binary' }>): void {
  const bytes = base64ToBytes(file.base64)
  const url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer]))
  const link = document.createElement('a')
  link.href = url
  link.download = file.path.split('/').pop() ?? file.path
  link.click()
  URL.revokeObjectURL(url)
}

export function SkillFileEditor({ file, problems, canEdit, onText, onReplace }: SkillFileEditorProps): JSX.Element {
  const t = useTranslations(platformCopy)
  const upload = useRef<HTMLInputElement>(null)

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3" data-testid="skill-file-editor">
      <p className="text-name text-foreground truncate font-mono font-medium">{file.path}</p>
      <SkillFileProblems problems={problems} testId="skill-file-problems" />
      {file.kind === 'text' ? (
        <Textarea
          value={file.text}
          readOnly={!canEdit}
          onChange={(event) => onText(event.target.value)}
          spellCheck={false}
          aria-label={t('skills.page.editorLabel', { path: file.path })}
          aria-invalid={problems.length > 0 || undefined}
          className="min-h-[28rem] font-mono text-[13px] leading-5 [field-sizing:fixed] resize-y"
        />
      ) : (
        <div className="bg-sheet shadow-sm flex flex-col gap-4 rounded-lg p-4" data-testid="skill-binary-file">
          <div className="flex items-center gap-3">
            <FileQuestion aria-hidden className="text-muted-foreground size-5" />
            <div className="min-w-0">
              <p className="text-name font-medium">{t('skills.page.binaryTitle')}</p>
              <p className="text-meta text-muted-foreground">
                {t('skills.page.binarySize', { size: formatBytes(file.size) })}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canEdit ? (
              <>
                <Button size="sm" variant="secondary" onClick={() => upload.current?.click()} data-testid="platform-skill-binary-replace">
                  <Upload aria-hidden />
                  {t('skills.page.binaryReplace')}
                </Button>
                <input
                  ref={upload}
                  type="file"
                  className="hidden"
                  data-testid="skill-binary-upload"
                  onChange={(event) => {
                    const chosen = event.target.files?.[0]
                    event.target.value = ''
                    if (chosen) void chosen.arrayBuffer().then((buffer) => onReplace(new Uint8Array(buffer)))
                  }}
                />
              </>
            ) : null}
            <Button size="sm" variant="secondary" onClick={() => download(file)} data-testid="platform-skill-binary-download">
              <Download aria-hidden />
              {t('skills.page.binaryDownload')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
