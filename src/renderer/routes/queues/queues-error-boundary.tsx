import { PanelShell } from '@renderer/components/desktop-kit/panel/panel-shell'
import { Button } from '@renderer/components/ui/button'
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

function QueuesFailure({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <PanelShell title={t('queues.title')} contentClassName="px-6">
      <div
        role="alert"
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-10 text-center"
      >
        <p className="text-sm font-medium text-foreground">
          {t('queues.errors.unavailable')}
        </p>
        <Button size="sm" variant="outline" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      </div>
    </PanelShell>
  )
}

interface State {
  error: Error | null
}

/** Keeps a rendering failure in the Queue Manager from taking down the app. */
export class QueuesErrorBoundary extends Component<
  { children: ReactNode },
  State
> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('QueuesErrorBoundary', error, info.componentStack)
  }

  retry = () => this.setState({ error: null })

  render() {
    return this.state.error !== null ? (
      <QueuesFailure onRetry={this.retry} />
    ) : (
      this.props.children
    )
  }
}
