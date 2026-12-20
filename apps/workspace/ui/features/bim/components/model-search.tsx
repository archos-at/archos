'use client'

import { useMemo, useState, type JSX } from 'react'
import { Scan } from 'lucide-react'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'

import type { BimViewerElement } from '../lib/model-index'
import { elementName } from '../lib/model-menu'
import { searchElements } from '../lib/model-search'
import { ViewerSurface } from './viewer'

export interface ModelSearchProps {
  elements: readonly BimViewerElement[]
  classLabel: (ifcType: string) => string
  labels: { placeholder: string; empty: string; isolateAll: (count: number) => string; more: (count: number) => string }
  onPick: (element: BimViewerElement) => void
  onIsolate: (expressIds: readonly number[]) => void
  onClose: () => void
}

/** Spotlight for the model: drops in at the top of the stage, finds by name, class, storey, tag or GlobalId, and frames the pick. */
export function ModelSearch({ elements, classLabel, labels, onPick, onIsolate, onClose }: ModelSearchProps): JSX.Element {
  const [query, setQuery] = useState('')
  const { hits, all } = useMemo(() => searchElements(elements, query, classLabel), [elements, query, classLabel])
  return (
    <ViewerSurface
      className="pointer-events-auto absolute top-3 left-1/2 z-40 w-[min(28rem,calc(100%-1.5rem))] -translate-x-1/2 overflow-hidden p-0"
      data-testid="model-search"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onClose()
      }}
    >
      <Command shouldFilter={false} label={labels.placeholder} className="rounded-none bg-transparent">
        <CommandInput autoFocus value={query} onValueChange={setQuery} placeholder={labels.placeholder} />
        {query.trim() !== '' && (
          <CommandList>
            <CommandEmpty>{labels.empty}</CommandEmpty>
            {all.length > 1 && (
              <CommandItem value="isolate-all" onSelect={() => onIsolate(all)} data-attr="model-search-isolate">
                <Scan className="size-3.5" aria-hidden />
                {labels.isolateAll(all.length)}
              </CommandItem>
            )}
            {hits.map((element) => (
              <CommandItem key={element.expressId} value={String(element.expressId)} onSelect={() => onPick(element)}>
                <span className="min-w-0 flex-1 truncate">{elementName(element)}</span>
                {element.storeyName && <span className="text-muted-foreground shrink-0 text-xs">{element.storeyName}</span>}
              </CommandItem>
            ))}
            {all.length > hits.length && (
              <div className="text-muted-foreground px-2 py-1.5 text-xs">{labels.more(all.length - hits.length)}</div>
            )}
          </CommandList>
        )}
      </Command>
    </ViewerSurface>
  )
}
