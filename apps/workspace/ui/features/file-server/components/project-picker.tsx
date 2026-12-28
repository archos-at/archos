'use client'

import { useId, useMemo, useState, type JSX } from 'react'
import { Check, ChevronsUpDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FolderToLink } from '@/lib/file-server/wire'
import { cn } from '@/lib/utils'
import { matchesEveryWord } from '@/shared/utils/every-word'
import type { ProjectChoice } from '../lib/matching'

export interface ProjectPickerProps {
  folder: FolderToLink
  chosen: ProjectChoice | null
  /** The choice is ours, nobody confirmed it yet. */
  suggested: boolean
  projects: readonly ProjectChoice[]
  onChoose: (project: ProjectChoice) => void
}

export function ProjectPicker({ folder, chosen, suggested, projects, onChoose }: ProjectPickerProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [open, setOpen] = useState(false)
  const list = useId()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          role="combobox"
          aria-expanded={open}
          aria-controls={list}
          aria-label={chosen ? t('matching.chosenFor', { folder: folder.name, project: chosen.name }) : t('matching.chooseFor', { folder: folder.name })}
          className={cn('w-full min-w-0 justify-between', !chosen && 'text-muted-foreground')}
          data-attr="file-server-project-choose"
          data-testid="file-server-project-choose"
        >
          <span className="min-w-0 flex-1 truncate text-left">{chosen?.name ?? t('matching.choose')}</span>
          {suggested && <span className="text-meta text-muted-foreground font-normal">{t('matching.suggested')}</span>}
          <ChevronsUpDown className="text-muted-foreground size-3.5!" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent id={list} align="start" className="w-(--radix-popover-trigger-width) min-w-72 p-0">
        <ProjectList
          folder={folder}
          chosen={chosen}
          projects={projects}
          onChoose={(project) => {
            onChoose(project)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function ProjectList({ folder, chosen, projects, onChoose }: Omit<ProjectPickerProps, 'suggested'>): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const [query, setQuery] = useState('')
  const { likely, others } = useMemo(() => {
    const likelyIds = new Set(folder.likely.map(({ projectId }) => projectId))
    const found = projects.filter(({ name }) => matchesEveryWord([name], query))
    return { likely: found.filter(({ id }) => likelyIds.has(id)), others: found.filter(({ id }) => !likelyIds.has(id)) }
  }, [folder.likely, projects, query])
  const row = (project: ProjectChoice): JSX.Element => (
    <CommandItem key={project.id} value={project.id} onSelect={() => onChoose(project)} data-testid="file-server-project-option">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{project.name}</span>
      <Check className={cn('size-4', project.id !== chosen?.id && 'invisible')} aria-hidden />
    </CommandItem>
  )
  return (
    <Command shouldFilter={false} className="[&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium" label={t('matching.searchProject')}>
      <CommandInput value={query} onValueChange={setQuery} placeholder={t('matching.searchProject')} />
      <CommandList>
        <CommandEmpty>{t('matching.noProject')}</CommandEmpty>
        {likely.length > 0 && <CommandGroup heading={t('matching.suggested')}>{likely.map(row)}</CommandGroup>}
        {others.length > 0 && <CommandGroup>{others.map(row)}</CommandGroup>}
      </CommandList>
    </Command>
  )
}
