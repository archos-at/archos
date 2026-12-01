import type { JSX } from 'react'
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
              .then(({ src, alt }) => onChange(`${value}\n\n![${alt ?? ''}](${src})`))
              .catch(() => onImageRefused?.('upload'))
          }}
        />
      )}
      {trailing}
    </div>
  )
}
