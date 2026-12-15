import type { JSX, ReactNode } from 'react'
import { FilePreviewBridge } from '@/features/documents/components/file-preview-host'

export default function BaseKnowledgeLayout({ children }: { children: ReactNode }): JSX.Element {
  return <FilePreviewBridge>{children}</FilePreviewBridge>
}
