'use client'

import { useState, type JSX } from 'react'
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Check, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { focusPanelUnderFinger } from '@/components/ui/overlay-focus'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { CODE_LANGUAGES, codeLanguage } from '../lib/code-languages'

function LanguagePicker({ chosen, name: chosenName, onPick }: { chosen: string | null; name: string; onPick: (language: string | null) => void }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const row = (id: string | null, name: string, also: readonly string[]): JSX.Element => (
    <CommandItem key={id ?? ''} value={name} keywords={[...also]} onSelect={() => onPick(id)} className="pointer-coarse:min-h-11" data-testid="page-code-language-choice" data-attr="page-code-language-pick">
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {id === chosen && <Check aria-hidden />}
    </CommandItem>
  )
  return (
    <Command loop defaultValue={chosenName} label={t('code.languages')} className="rounded-control bg-transparent">
      <CommandInput placeholder={t('code.search')} aria-label={t('code.search')} data-testid="page-code-language-search" />
      <CommandList className="max-h-[min(18rem,50dvh)] p-1">
        <CommandEmpty>{t('code.none')}</CommandEmpty>
        {row(null, t('code.plain'), ['text', 'plain', 'txt'])}
        {CODE_LANGUAGES.map(({ id, name, also }) => row(id, name, [id, ...also]))}
      </CommandList>
    </Command>
  )
}

export function CodeBlock({ node, editor, updateAttributes }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const [isOpen, setIsOpen] = useState(false)
  const language = codeLanguage(node.attrs.language as string | null)
  const name = language?.name ?? t('code.plain')
  return (
    <NodeViewWrapper className={cn('group/code relative', language && '[&>pre]:pt-9!', editor.isEditable && 'pointer-coarse:[&>pre]:pt-11!')} data-testid="page-code">
      {editor.isEditable ? (
        <Popover open={isOpen} onOpenChange={setIsOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              contentEditable={false}
              className={cn(
                'text-muted-foreground bg-desk absolute top-1 right-1 z-10 h-6 gap-1 px-1.5 text-xs select-none pointer-coarse:h-11 pointer-coarse:px-3',
                !language && 'opacity-0 group-focus-within/code:opacity-100 group-hover/code:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100'
              )}
              aria-label={t('code.language', { language: name })}
              data-testid="page-code-language"
              data-attr="page-code-language"
              onMouseDown={(event) => event.preventDefault()}
            >
              {name}
              <ChevronDown aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-60 p-0"
            onOpenAutoFocus={focusPanelUnderFinger}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              editor.view.focus()
            }}
          >
            <LanguagePicker
              chosen={language?.id ?? null}
              name={name}
              onPick={(picked) => {
                setIsOpen(false)
                if (picked !== (language?.id ?? null)) updateAttributes({ language: picked })
              }}
            />
          </PopoverContent>
        </Popover>
      ) : (
        language && <span className="text-muted-foreground absolute top-2 right-3 text-xs select-none">{name}</span>
      )}
      <NodeViewContent<'pre'> as="pre" spellCheck={false} />
    </NodeViewWrapper>
  )
}
