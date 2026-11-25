import { APP_NAME } from '@shared/constants'
import { ADD_TASK_COLLAPSED_HEIGHT } from '@shared/constants/add-task'
import type { WindowId } from '@shared/types/window'
import { WindowRoutes } from '@shared/types/window'

export type { WindowId }

export interface WindowConfig {
  id: WindowId
  title: string
  width: number
  height: number
  minWidth?: number
  minHeight?: number
  resizable: boolean
  route: string
  closeBehavior: 'hide' | 'destroy'
  persistBounds: boolean
  maximizable: boolean
  vibrancy: boolean
  liquidGlass: boolean
  transparent?: boolean
  skipTaskbar?: boolean
}

export const WINDOW_CONFIGS: Record<WindowId, WindowConfig> = {
  main: {
    id: 'main',
    title: APP_NAME,
    width: 914,
    height: 672,
    minWidth: 914,
    minHeight: 672,
    resizable: true,
    route: WindowRoutes.main,
    closeBehavior: 'hide',
    persistBounds: true,
    maximizable: true,
    vibrancy: true,
    liquidGlass: true,
    transparent: true,
  },
  'add-task': {
    id: 'add-task',
    title: 'New Task',
    width: 640,
    height: ADD_TASK_COLLAPSED_HEIGHT,
    resizable: false,
    route: WindowRoutes['add-task'],
    closeBehavior: 'destroy',
    persistBounds: false,
    maximizable: false,
    vibrancy: false,
    liquidGlass: false,
    transparent: false,
  },
  'batch-download': {
    id: 'batch-download',
    title: 'Download All Links',
    width: 880,
    height: 580,
    minWidth: 720,
    minHeight: 480,
    resizable: true,
    route: WindowRoutes['batch-download'],
    closeBehavior: 'hide',
    persistBounds: true,
    maximizable: true,
    vibrancy: false,
    liquidGlass: false,
    transparent: false,
  },
  'floating-badge': {
    id: 'floating-badge',
    title: 'Link Accumulator',
    width: 140,
    height: 48,
    resizable: false,
    route: WindowRoutes['floating-badge'],
    closeBehavior: 'hide',
    persistBounds: false,
    maximizable: false,
    vibrancy: false,
    liquidGlass: false,
    transparent: true,
    skipTaskbar: true,
  },
  onboarding: {
    id: 'onboarding',
    title: APP_NAME,
    width: 400,
    height: 670,
    resizable: false,
    route: WindowRoutes.onboarding,
    closeBehavior: 'destroy',
    persistBounds: false,
    maximizable: false,
    vibrancy: false,
    liquidGlass: true,
    transparent: false,
  },
}
