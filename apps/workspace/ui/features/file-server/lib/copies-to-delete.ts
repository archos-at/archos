import type { CopiesToDelete } from '@/lib/file-server/wire'

export const howManyToDelete = (copies: CopiesToDelete | undefined): number => copies?.projects.reduce((sum, { documentIds }) => sum + documentIds.length, 0) ?? 0
