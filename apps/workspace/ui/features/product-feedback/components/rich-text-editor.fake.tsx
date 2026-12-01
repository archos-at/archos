import type { JSX } from 'react'
import { useRef } from 'react'
import type { RichTextEditorProps } from '@/components/ui/rich-text-editor'

export function FakeRichTextEditor({
  id,
  value,
  onChange,
  placeholder,
  disabled,
  autoFocus,
  ariaLabel,
  invalid,
  testId,
  uploadImage,
  onImageRefused,
  onSubmitShortcut,
  trailing,
}: RichTextEditorProps): JSX.Element {
  const latest = useRef(value)
  latest.current = value
  return (
    <div>
      <textarea
        id={id}
        data-testid={testId}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            event.stopPropagation()
            onSubmitShortcut?.()
          }
        }}
      />
      {uploadImage && (
        <input
          type="file"
          data-testid={testId ? `${testId}-image-input` : undefined}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (!file) return
            uploadImage(file)
              .then(({ src, alt }) => onChange(`${latest.current}\n\n![${alt ?? ''}](${src})`))
              .catch(() => onImageRefused?.('upload'))
          }}
        />
      )}
      {trailing}
    </div>
  )
}
