import { mountView } from '../host/host-app'
import { PlanMeasureView } from './plan-measure-view'

mountView({ name: 'plan-measure', View: PlanMeasureView, fullscreen: true })
