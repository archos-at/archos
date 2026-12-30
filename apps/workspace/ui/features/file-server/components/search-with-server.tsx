'use client'

import type { JSX } from 'react'
import { SearchWorkspace, type SearchWorkspaceProps } from '@/features/search'
import { FoundInOffice } from './found-in-office'

/** The office’s search, with what its own server has under the same words below what the workspace has. */
export const SearchWithServer = (props: Omit<SearchWorkspaceProps, 'onServer'>): JSX.Element => (
  <SearchWorkspace {...props} onServer={(words, projectId) => <FoundInOffice key={projectId} words={words} projectId={projectId} />} />
)
