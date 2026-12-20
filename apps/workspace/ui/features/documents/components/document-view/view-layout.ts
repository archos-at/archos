import { DOCUMENT_WIDE_MIN_PX, isWideFrame } from '@/components/ui/document-frame'

export type ViewPlacement = 'page' | 'beside'

export type ViewWidth = 'narrow' | 'wide'

export type ViewDevice = 'phone' | 'touch' | 'pointer'

export interface ViewLayout {
  placement: ViewPlacement
  width: ViewWidth
  device: ViewDevice
}

export const WIDE_VIEW_MIN_PX = DOCUMENT_WIDE_MIN_PX

export const viewWidthOf = (px: number): ViewWidth => (isWideFrame(px) ? 'wide' : 'narrow')

export const viewDeviceOf = ({ phone, coarse }: { phone: boolean; coarse: boolean }): ViewDevice =>
  phone ? 'phone' : coarse ? 'touch' : 'pointer'

export const measuresOn = (device: ViewDevice): boolean => device !== 'phone'

export const startingWidthOf = (placement: ViewPlacement, device: ViewDevice): ViewWidth =>
  placement === 'page' && device !== 'phone' ? 'wide' : 'narrow'
