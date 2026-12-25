'use client'

import type { JSX, ReactNode } from 'react'
import * as React from 'react'
import { Extension, type Editor } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import { Placeholder } from '@tiptap/extensions'
import { Markdown } from '@tiptap/markdown'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
  Bold,
  Code,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  type LucideIcon,
  Quote,
  SquareCode,
  Strikethrough,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { ToolbarIconButton } from '@/components/ui/floating-toolbar'
import { FIELD_FOCUS_WITHIN_RING } from '@/components/ui/focus-ring'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { cn } from '@/lib/utils'
import { filesMeant } from '@/shared/utils/clipboard-files'

export type RichTextImageRefusal = 'upload' | 'tooMany' | 'type' | 'tooLarge'

export interface RichTextEditorProps {
  value: string
  onChange: (markdown: string) => void
  placeholder?: string
  disabled?: boolean
  autoFocus?: boolean
  id?: string
  ariaLabel?: string
  ariaDescribedBy?: string
  invalid?: boolean
  className?: string
  contentClassName?: string
  testId?: string
  uploadImage?: (file: File) => Promise<{ src: string; alt?: string }>
  acceptImages?: string
  maxImages?: number
  maxImageBytes?: number
  onImageRefused?: (reason: RichTextImageRefusal) => void
  onUploadingChange?: (uploading: boolean) => void
  onSubmitShortcut?: () => void
  trailing?: ReactNode
}

const EDITOR_SURFACE = cn(
  'max-w-none px-3.5 py-2.5 text-sm leading-relaxed pointer-coarse:text-base',
  '[&_p]:my-1.5 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0',
  '[&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5',
  '[&_blockquote]:text-muted-foreground [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:pl-3',
  '[&_code]:bg-muted [&_code]:rounded-sm [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em]',
  '[&_pre]:bg-muted [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
  '[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2',
  '[&_h1]:text-base [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold',
  '[&_img]:my-2 [&_img]:max-h-48 [&_img]:max-w-full [&_img]:w-auto [&_img]:rounded-md [&_img]:border',
  '[&_img.ProseMirror-selectednode]:outline-ring [&_img.ProseMirror-selectednode]:outline-2 [&_img.ProseMirror-selectednode]:outline-offset-2',
  '[&_p.is-editor-empty:first-child]:before:text-muted-foreground [&_p.is-editor-empty:first-child]:before:pointer-events-none',
  '[&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0',
  '[&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]'
)

function imageCount(editor: Editor): number {
  let count = 0
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'image') count += 1
  })
  return count
}

function accepts(accept: string, type: string): boolean {
  return accept
    .split(',')
    .map((entry) => entry.trim())
    .some((entry) => entry === type || (entry.endsWith('/*') && type.startsWith(entry.slice(0, -1))))
}

function imagesOf(files: FileList | readonly File[] | null | undefined): File[] {
  return Array.from(files ?? []).filter((file) => file.type.startsWith('image/'))
}

function normalizedHref(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`
  return /^(https?:|mailto:)/i.test(withScheme) ? withScheme : null
}

export function RichTextEditor({
  value,
  onChange,
  placeholder,
  disabled = false,
  autoFocus = false,
  id,
  ariaLabel,
  ariaDescribedBy,
  invalid = false,
  className,
  contentClassName = 'min-h-28 [&>div]:min-h-28',
  testId,
  uploadImage,
  acceptImages = 'image/*',
  maxImages = Number.POSITIVE_INFINITY,
  maxImageBytes = Number.POSITIVE_INFINITY,
  onImageRefused,
  onUploadingChange,
  onSubmitShortcut,
  trailing,
}: RichTextEditorProps): JSX.Element {
  const t = useTranslations(commonCopy)
  const [uploading, setUploading] = React.useState(0)
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const latest = React.useRef({ onChange, onSubmitShortcut, uploadImage, onImageRefused, onUploadingChange, maxImages, placeholder })
  latest.current = { onChange, onSubmitShortcut, uploadImage, onImageRefused, onUploadingChange, maxImages, placeholder }
  const pending = React.useRef(0)
  const generation = React.useRef(0)
  const insertImagesRef = React.useRef<(files: File[], at?: number) => void>(() => undefined)
  const written = React.useRef(value)

  const editor = useEditor({
    immediatelyRender: false,
    editable: !disabled,
    autofocus: autoFocus ? 'end' : false,
    content: value,
    contentType: 'markdown',
    extensions: [
      StarterKit.configure({
        underline: false,
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      Image.configure({ inline: false, allowBase64: false }),
      Placeholder.configure({ placeholder: () => latest.current.placeholder ?? '' }),
      Markdown,
      Extension.create({
        name: 'submitShortcut',
        priority: 1000,
        addKeyboardShortcuts: () => ({
          'Mod-Enter': () => {
            latest.current.onSubmitShortcut?.()
            return Boolean(latest.current.onSubmitShortcut)
          },
        }),
      }),
    ],
    editorProps: {
      attributes: {
        class: EDITOR_SURFACE,
        role: 'textbox',
        'aria-multiline': 'true',
        ...(id ? { id } : {}),
        ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
        ...(ariaDescribedBy ? { 'aria-describedby': ariaDescribedBy } : {}),
        ...(invalid ? { 'aria-invalid': 'true' } : {}),
        ...(testId ? { 'data-testid': testId } : {}),
      },
      transformPastedHTML: (html) => html.replace(/<img\b[^>]*>/gi, ''),
      handlePaste: (_view, event) => {
        const files = imagesOf(filesMeant(event.clipboardData))
        if (files.length === 0 || !latest.current.uploadImage) return false
        event.preventDefault()
        insertImagesRef.current(files)
        return true
      },
      handleDrop: (view, event) => {
        const files = imagesOf(event.dataTransfer?.files)
        if (files.length === 0 || !latest.current.uploadImage) return false
        event.preventDefault()
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
        insertImagesRef.current(files, at)
        return true
      },
    },
    onUpdate: ({ editor: current }) => {
      written.current = current.getMarkdown().trimEnd()
      latest.current.onChange(written.current)
    },
  })

  const settle = (delta: number): void => {
    pending.current += delta
    setUploading(pending.current)
    latest.current.onUploadingChange?.(pending.current > 0)
  }

  insertImagesRef.current = (files, at) => {
    const upload = latest.current.uploadImage
    if (!editor || !upload) return
    const accepted = files.filter((file) => accepts(acceptImages, file.type))
    if (accepted.length < files.length) latest.current.onImageRefused?.('type')
    const fitting = accepted.filter((file) => file.size <= maxImageBytes)
    if (fitting.length < accepted.length) latest.current.onImageRefused?.('tooLarge')
    const room = latest.current.maxImages - imageCount(editor) - pending.current
    if (fitting.length > Math.max(0, room)) latest.current.onImageRefused?.('tooMany')
    const started = generation.current
    for (const file of fitting.slice(0, Math.max(0, room))) {
      settle(1)
      void upload(file)
        .then(({ src, alt }) => {
          if (generation.current !== started || editor.isDestroyed) return
          const image = { type: 'image', attrs: { src, alt: alt ?? '' } }
          const position = at !== undefined && at <= editor.state.doc.content.size ? at : undefined
          const chain = editor.chain().focus()
          ;(position === undefined ? chain.insertContent(image) : chain.insertContentAt(position, image)).run()
        })
        .catch(() => latest.current.onImageRefused?.('upload'))
        .finally(() => settle(-1))
    }
  }

  React.useEffect(() => {
    editor?.setEditable(!disabled, false)
  }, [editor, disabled])

  const previousValue = React.useRef(value)
  React.useEffect(() => {
    if (value === '' && previousValue.current !== '' && written.current !== '') generation.current += 1
    previousValue.current = value
    if (editor && value === '' && !editor.isEmpty) editor.commands.clearContent()
  }, [editor, value])

  const active = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current
        ? {
            bold: current.isActive('bold'),
            italic: current.isActive('italic'),
            strike: current.isActive('strike'),
            code: current.isActive('code'),
            link: current.isActive('link'),
            bulletList: current.isActive('bulletList'),
            orderedList: current.isActive('orderedList'),
            blockquote: current.isActive('blockquote'),
            codeBlock: current.isActive('codeBlock'),
          }
        : null,
  })

  const marks: Array<{ key: keyof NonNullable<typeof active>; icon: LucideIcon; label: string; run: () => void }> = editor
    ? [
        { key: 'bold', icon: Bold, label: t('richText.bold'), run: () => editor.chain().focus().toggleBold().run() },
        { key: 'italic', icon: Italic, label: t('richText.italic'), run: () => editor.chain().focus().toggleItalic().run() },
        { key: 'strike', icon: Strikethrough, label: t('richText.strike'), run: () => editor.chain().focus().toggleStrike().run() },
        { key: 'code', icon: Code, label: t('richText.code'), run: () => editor.chain().focus().toggleCode().run() },
      ]
    : []
  const blocks: typeof marks = editor
    ? [
        { key: 'bulletList', icon: List, label: t('richText.bulletList'), run: () => editor.chain().focus().toggleBulletList().run() },
        { key: 'orderedList', icon: ListOrdered, label: t('richText.orderedList'), run: () => editor.chain().focus().toggleOrderedList().run() },
        { key: 'blockquote', icon: Quote, label: t('richText.quote'), run: () => editor.chain().focus().toggleBlockquote().run() },
        { key: 'codeBlock', icon: SquareCode, label: t('richText.codeBlock'), run: () => editor.chain().focus().toggleCodeBlock().run() },
      ]
    : []

  return (
    <div
      data-slot="rich-text-editor"
      aria-invalid={invalid || undefined}
      aria-disabled={disabled || undefined}
      className={cn(
        'border-input bg-input-background flex w-full flex-col rounded-control border transition-[color,opacity] duration-quick motion-reduce:transition-none',
        FIELD_FOCUS_WITHIN_RING,
        'aria-invalid:border-destructive aria-disabled:opacity-50',
        className
      )}
    >
      <div
        role="toolbar"
        aria-label={t('richText.toolbar')}
        className="flex flex-wrap items-center gap-0.5 border-b px-1.5 py-1"
      >
        {marks.map((item) => (
          <ToolbarIconButton
            key={item.key}
            aria-label={item.label}
            title={item.label}
            aria-pressed={active?.[item.key] ?? false}
            disabled={disabled}
            onClick={item.run}
          >
            <item.icon aria-hidden />
          </ToolbarIconButton>
        ))}
        {editor && <LinkButton editor={editor} active={active?.link ?? false} disabled={disabled} />}
        <span aria-hidden className="bg-border mx-1 h-4 w-px" />
        {blocks.map((item) => (
          <ToolbarIconButton
            key={item.key}
            aria-label={item.label}
            title={item.label}
            aria-pressed={active?.[item.key] ?? false}
            disabled={disabled}
            onClick={item.run}
          >
            <item.icon aria-hidden />
          </ToolbarIconButton>
        ))}
        {uploadImage && (
          <>
            <span aria-hidden className="bg-border mx-1 h-4 w-px" />
            <ToolbarIconButton
              aria-label={t('richText.image')}
              title={t('richText.image')}
              disabled={disabled}
              onClick={() => fileInputRef.current?.click()}
              data-testid={testId ? `${testId}-image` : undefined}
            >
              <ImagePlus aria-hidden />
            </ToolbarIconButton>
            <input
              ref={fileInputRef}
              type="file"
              accept={acceptImages}
              multiple
              hidden
              data-testid={testId ? `${testId}-image-input` : undefined}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? [])
                event.target.value = ''
                insertImagesRef.current(files)
              }}
            />
          </>
        )}
        {uploading > 0 && (
          <span role="status" className="text-muted-foreground ml-1 flex items-center gap-1.5 text-xs">
            <Spinner className="size-3.5" />
            {t('richText.uploading')}
          </span>
        )}
        {trailing && <div className="ml-auto flex items-center gap-2">{trailing}</div>}
      </div>
      <EditorContent editor={editor} className={cn('flex-1 overflow-y-auto', contentClassName)} />
    </div>
  )
}

function LinkButton({ editor, active, disabled }: { editor: Editor; active: boolean; disabled: boolean }): JSX.Element {
  const t = useTranslations(commonCopy)
  const [open, setOpen] = React.useState(false)
  const [href, setHref] = React.useState('')
  const [refused, setRefused] = React.useState(false)
  const refusalId = React.useId()

  function apply(event: React.FormEvent): void {
    event.preventDefault()
    event.stopPropagation()
    const target = normalizedHref(href)
    if (!target && href.trim()) return setRefused(true)
    const chain = editor.chain().focus().extendMarkRange('link')
    if (!target) chain.unsetLink()
    else {
      chain.command(({ tr, commands }) =>
        tr.selection.empty
          ? commands.insertContent({ type: 'text', text: href.trim(), marks: [{ type: 'link', attrs: { href: target } }] })
          : commands.setLink({ href: target }),
      )
    }
    chain.run()
    setOpen(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setHref((editor.getAttributes('link').href as string | undefined) ?? '')
        setRefused(false)
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <ToolbarIconButton aria-label={t('richText.link')} title={t('richText.link')} aria-pressed={active} disabled={disabled}>
          <Link2 aria-hidden />
        </ToolbarIconButton>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        <form onSubmit={apply} className="flex flex-col gap-2">
          <Input
            autoFocus
            type="text"
            inputMode="url"
            value={href}
            onChange={(event) => {
              setHref(event.target.value)
              setRefused(false)
            }}
            aria-invalid={refused || undefined}
            aria-describedby={refused ? refusalId : undefined}
            placeholder={t('richText.linkPlaceholder')}
            aria-label={t('richText.link')}
          />
          {refused && (
            <p id={refusalId} role="alert" className="arrives text-destructive text-xs">
              {t('richText.linkRefused')}
            </p>
          )}
          <div className="flex justify-end gap-2">
            {active && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  editor.chain().focus().extendMarkRange('link').unsetLink().run()
                  setOpen(false)
                }}
              >
                {t('richText.linkRemove')}
              </Button>
            )}
            <Button type="submit" size="sm">
              {t('richText.linkApply')}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}
