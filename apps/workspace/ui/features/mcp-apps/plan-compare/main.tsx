import { mountView } from '../host/host-app'
import { PlanCompareView } from './plan-compare-view'

mountView({ name: 'plan-compare', View: PlanCompareView, fullscreen: true })
