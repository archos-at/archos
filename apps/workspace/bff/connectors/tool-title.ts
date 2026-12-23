import { humanizeKey } from '@/lib/text/humanize-key'
import type { ConnectorTool } from './vocabulary'

/** The service's own title, or its tool's name in words where it gives none. */
export const toolTitleOf = ({ title, name }: Pick<ConnectorTool, 'title' | 'name'>): string => title ?? humanizeKey(name)
