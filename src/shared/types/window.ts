export type WindowId =
  | 'main'
  | 'add-task'
  | 'onboarding'
  | 'batch-download'
  | 'floating-badge'

export const WindowRoutes: Record<WindowId, string> = {
  main: '?w=main',
  'add-task': '?w=add-task',
  onboarding: '?w=onboarding',
  'batch-download': '?w=batch-download',
  'floating-badge': '?w=floating-badge',
} as const
