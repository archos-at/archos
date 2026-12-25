import type { JSX, ReactNode } from 'react'
import {
  AppWindow,
  Building2,
  CloudOff,
  Download,
  FileBox,
  Hourglass,
  KeyRound,
  Lock,
  LogIn,
  MonitorOff,
  RefreshCw,
  Repeat2,
  Unplug,
  UserRoundCheck,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { BRAND_MARK, PRODUCT_NAME } from '@/lib/brand'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import type { Notice, WaitingKind } from '../lib/station'

export type PicturedKind = WaitingKind | Notice['kind']

export const ICON_OF: Readonly<Record<PicturedKind, LucideIcon | 'busy'>> = {
  loading: 'busy',
  connecting: 'busy',
  asking: UserRoundCheck,
  slow: Hourglass,
  'signed-out': LogIn,
  offline: CloudOff,
  unreachable: RefreshCw,
  'other-office': Repeat2,
  missing: Download,
  outdated: Download,
  stopped: RefreshCw,
  locked: KeyRound,
  unsupported: MonitorOff,
  blocked: AppWindow,
  trouble: Unplug,
  'no-model': FileBox,
  away: MonitorOff,
  'switched-off': Lock,
  closed: FileBox,
  several: AppWindow,
  'not-connected': Unplug,
  unlinked: FileBox,
  elsewhere: FileBox,
  unshared: Users,
  copied: Users,
}

const Tile = ({ children }: { children: ReactNode }): JSX.Element => (
  <span className="bg-sheet rounded-surface flex size-14 items-center justify-center shadow-sm">
    {children}
  </span>
)

/** The program on one side, the workspace on the other, and between them what keeps them apart. */
export function StationPicture({ kind }: { kind: PicturedKind }): JSX.Element {
  const Icon = ICON_OF[kind]
  const line = cn('border-foreground/25 w-6 border-t-2', Icon !== 'busy' && 'border-dashed')
  return (
    <div className="flex items-center" aria-hidden data-testid="cad-station-picture">
      <Tile>
        <Building2 className="text-muted-foreground size-6" strokeWidth={1.5} />
      </Tile>
      <span className={line} />
      <span className="flex size-9 items-center justify-center">
        {Icon === 'busy' ? (
          <Spinner size="lg" aria-hidden className="text-muted-foreground" />
        ) : (
          <Icon className="text-foreground size-6" />
        )}
      </span>
      <span className={line} />
      <Tile>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox={BRAND_MARK.viewBox} fill="currentColor" className="text-foreground aspect-square h-5 w-auto shrink-0" role="img" aria-label={PRODUCT_NAME}>
          <path d={BRAND_MARK.path} />
        </svg>
      </Tile>
    </div>
  )
}
