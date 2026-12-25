'use client'

import { type JSX, type ReactNode, useEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { PresentChips } from '@/components/motion/presence-list'
import { FIELD_FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { changeDocuments } from '@/lib/documents/document-changes'
import { cn } from '@/lib/utils'

export interface ChipsField {
  text: string
  items: readonly string[]
  saving: boolean
  add: (item: string) => void
}

export interface DocumentChipsEditorProps {
  documentId: string
  heading: string
  initial: readonly string[]
  max: number
  /** The item the typed text stands for, null when it stands for none. */
  resolve: (text: string, items: readonly string[]) => string | null
  changeOf: (items: string[]) => { tags: readonly string[]; topics?: readonly string[] }
  onSaved?: (documentId: string, items: string[]) => void
  saveError: string
  placeholder: string
  addLabel: string
  inputClassName: string
  maxLength?: number
  labelOf?: (item: string) => string
  /** Whether a text that stands for no item stays in the field when it is left. */
  keepsUnresolved?: boolean
  readOnly?: boolean
  emptyText?: string
  whileTyping?: (field: ChipsField) => ReactNode
}

export function DocumentChipsEditor({
  documentId,
  heading,
  initial,
  max,
  resolve,
  changeOf,
  onSaved,
  saveError,
  placeholder,
  addLabel,
  inputClassName,
  maxLength,
  labelOf = (item) => item,
  keepsUnresolved = false,
  readOnly = false,
  emptyText,
  whileTyping,
}: DocumentChipsEditorProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const [items, setItems] = useState<string[]>([...initial])
  const [text, setText] = useState('')
  const [typing, setTyping] = useState(false)
  const [saving, setSaving] = useState(false)
  const dropped = useRef(false)

  const initialKey = initial.join('\u0000')
  const savingRef = useRef(false)
  savingRef.current = saving
  useEffect(() => {
    if (savingRef.current) return
    setItems([...initial])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKey])

  const save = async (next: string[]): Promise<void> => {
    const previous = items
    setItems(next)
    setSaving(true)
    try {
      const response = await changeDocuments(`/api/documents/${documentId}/tags`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changeOf(next)),
      })
      if (!response.ok) throw new Error(`Tag update failed (${response.status})`)
      onSaved?.(documentId, next)
    } catch {
      setItems(previous)
      toast.error(saveError)
    } finally {
      setSaving(false)
    }
  }

  const add = (item: string): void => {
    setText('')
    if (items.length >= max || items.some((existing) => existing.toLowerCase() === item.toLowerCase())) return
    void save([...items, item])
  }

  const take = (): boolean => {
    const item = resolve(text, items)
    if (item === null) return false
    add(item)
    return true
  }

  const leave = (): void => {
    const drop = dropped.current || (!take() && !keepsUnresolved)
    dropped.current = false
    if (drop) setText('')
    setTyping(false)
  }

  return (
    <div className="space-y-1.5">
      <p className="text-muted-foreground text-xs">{heading}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <PresentChips>
          {items.map((item) => (
            <span
              key={item}
              className="bg-muted text-muted-foreground inline-flex items-center gap-1 rounded-control px-2 py-0.5 text-xs font-medium"
            >
              {labelOf(item)}
              {!readOnly && (
                <button data-attr="files-remove-tag"
                  type="button"
                  onClick={() => void save(items.filter((existing) => existing !== item))}
                  disabled={saving}
                  aria-label={t('preview.removeTag', { tag: labelOf(item) })}
                  className="duration-snap hover:bg-hover hover:text-foreground focus-visible:ring-ring touch-target -mr-0.5 rounded-control p-0.5 transition-colors ease-out focus-visible:ring-2 disabled:opacity-50 motion-reduce:transition-none"
                >
                  <X className="size-3" aria-hidden />
                </button>
              )}
            </span>
          ))}
        </PresentChips>
        {items.length === 0 && readOnly && emptyText && <span className="text-muted-foreground text-xs">{emptyText}</span>}
        {!readOnly && items.length < max && (
          <span className="relative inline-flex items-center">
            {/* Follows the field's own left padding, which grows with it. */}
            <Plus
              className="text-muted-foreground pointer-coarse:left-3 pointer-events-none absolute left-1.5 size-3"
              aria-hidden
            />
            <input
              type="text"
              value={text}
              maxLength={maxLength}
              onChange={(event) => setText(event.target.value)}
              onFocus={() => setTyping(true)}
              onBlur={leave}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  take()
                }
                if (event.key === 'Escape') {
                  dropped.current = true
                  event.currentTarget.blur()
                }
              }}
              disabled={saving}
              placeholder={placeholder}
              aria-label={addLabel}
              className={cn('border-input text-foreground placeholder:text-muted-foreground pointer-coarse:h-11 pointer-coarse:pl-8 pointer-coarse:text-base h-6 rounded-control border border-dashed bg-transparent pl-6 pr-1.5 text-xs focus-visible:border-solid disabled:opacity-50', inputClassName, FIELD_FOCUS_RING)}
            />
          </span>
        )}
      </div>
      {!readOnly && typing && whileTyping?.({ text, items, saving, add })}
    </div>
  )
}
