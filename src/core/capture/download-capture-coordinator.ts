import { randomUUID } from 'node:crypto'
import { CAPTURE_TIMEOUT_MS } from '@shared/constants/capture'
import { Commands } from '@shared/protocol/commands'
import { type EventChannel, Events } from '@shared/protocol/events'
import type {
  CommandHandlerMap,
  QueryHandlerMap,
} from '@shared/protocol/handler-types'
import { Queries } from '@shared/protocol/queries'
import {
  type DownloadCaptureOutcome,
  type DownloadCaptureRequest,
  type DownloadCaptureSettled,
  downloadCaptureRequestSchema,
  type ResolveDownloadCaptureRequest,
  type ResolveDownloadCaptureResult,
  resolveDownloadCaptureRequestSchema,
} from '@shared/schemas/download-capture'
import type { CancellationToken } from 'vscode-jsonrpc'

/**
 * The user's answer to a pending capture. `start` and `later` may carry
 * overrides of the captured values; `cancel` never does.
 */
export type CaptureDecision =
  | { action: 'cancel' }
  | ({ action: 'start' | 'later' } & Omit<
      ResolveDownloadCaptureRequest,
      'captureId' | 'action'
    >)

/** What a requester supplies; the coordinator mints the id and timestamp. */
export type DownloadCaptureInput = Omit<
  DownloadCaptureRequest,
  'captureId' | 'createdAt' | 'source'
>

/** The subset of a cancellation token the coordinator reads. Structurally
 *  satisfied by vscode-jsonrpc's `CancellationToken`. */
export type CaptureCancellationToken = Pick<
  CancellationToken,
  'isCancellationRequested' | 'onCancellationRequested'
>

export interface DownloadCaptureCoordinatorDeps {
  /** Publishes `DownloadCaptureRequested` and `DownloadCaptureSettled`.
   *  Usually the core `EventBus.emit`. */
  emit: (channel: EventChannel, payload: unknown) => void
  /** How long a capture waits before it falls back to `later`. */
  timeoutMs?: number
  now?: () => number
  mintId?: () => string
}

interface PendingCapture {
  request: DownloadCaptureRequest
  resolve: (decision: CaptureDecision) => void
  timer: ReturnType<typeof setTimeout>
  disposeToken: (() => void) | null
}

const OUTCOME_BY_ACTION: Record<
  CaptureDecision['action'],
  DownloadCaptureOutcome
> = {
  start: 'started',
  later: 'queued',
  cancel: 'cancelled',
}

/**
 * Holds captured downloads until the user decides what to do with them.
 * Host-neutral: shells present `DownloadCaptureRequested` (or the pending
 * list) in their own UI and answer with `resolve()`.
 *
 * Every capture settles exactly once and publishes one
 * `DownloadCaptureSettled`:
 * - `resolve()` with the user's decision (`started` / `queued` / `cancelled`);
 * - the timeout, which decides `later` so a captured download is never lost
 *   (`expired`);
 * - the requester's cancellation token, or `cancelAll()` (`cancelled`).
 */
export class DownloadCaptureCoordinator {
  private readonly pending = new Map<string, PendingCapture>()
  private readonly timeoutMs: number
  private readonly now: () => number
  private readonly mintId: () => string

  constructor(private readonly deps: DownloadCaptureCoordinatorDeps) {
    this.timeoutMs = deps.timeoutMs ?? CAPTURE_TIMEOUT_MS
    this.now = deps.now ?? Date.now
    this.mintId = deps.mintId ?? randomUUID
  }

  /**
   * Queue a capture and wait for its decision. The promise rejects when
   * `input` violates the shared request schema; nothing is published then.
   * An already-cancelled token resolves `cancel` without publishing.
   */
  request(
    input: DownloadCaptureInput,
    token?: CaptureCancellationToken
  ): Promise<CaptureDecision> {
    let request: DownloadCaptureRequest
    try {
      request = downloadCaptureRequestSchema.parse({
        ...input,
        captureId: this.mintId(),
        source: 'browser',
        createdAt: this.now(),
      })
    } catch (error) {
      return Promise.reject(error)
    }
    if (token?.isCancellationRequested) {
      return Promise.resolve({ action: 'cancel' })
    }

    return new Promise<CaptureDecision>((resolve) => {
      const captureId = request.captureId
      const timer = setTimeout(
        () => this.settle(captureId, { action: 'later' }, 'expired'),
        this.timeoutMs
      )
      // A pending capture must not keep a Node host alive on its own.
      if (typeof timer === 'object' && timer && 'unref' in timer) timer.unref()
      const entry: PendingCapture = {
        request,
        resolve,
        timer,
        disposeToken: null,
      }
      this.pending.set(captureId, entry)
      if (token) {
        const subscription = token.onCancellationRequested(() => {
          this.settle(captureId, { action: 'cancel' }, 'cancelled')
        })
        entry.disposeToken = () => subscription.dispose()
      }
      this.deps.emit(Events.DownloadCaptureRequested, request)
    })
  }

  /** Apply the user's decision. False when the capture is unknown or has
   *  already settled. */
  resolve(captureId: string, decision: CaptureDecision): boolean {
    return this.settle(captureId, decision, OUTCOME_BY_ACTION[decision.action])
  }

  /** Pending captures in arrival order. */
  listPending(): DownloadCaptureRequest[] {
    return [...this.pending.values()].map((entry) => entry.request)
  }

  /** Cancel every pending capture, for example when the host shuts down or
   *  the bridge stops. */
  cancelAll(): void {
    for (const captureId of [...this.pending.keys()]) {
      this.settle(captureId, { action: 'cancel' }, 'cancelled')
    }
  }

  private settle(
    captureId: string,
    decision: CaptureDecision,
    outcome: DownloadCaptureOutcome
  ): boolean {
    const entry = this.pending.get(captureId)
    if (!entry) return false
    this.pending.delete(captureId)
    clearTimeout(entry.timer)
    entry.disposeToken?.()
    const settled: DownloadCaptureSettled = { captureId, outcome }
    this.deps.emit(Events.DownloadCaptureSettled, settled)
    entry.resolve(decision)
    return true
  }
}

function decisionFromRequest(
  request: ResolveDownloadCaptureRequest
): CaptureDecision {
  if (request.action === 'cancel') return { action: 'cancel' }
  const { captureId: _captureId, ...decision } = request
  return decision as CaptureDecision
}

/**
 * Renderer-facing handlers for both shells: `Commands.ResolveDownloadCapture`
 * and `Queries.ListPendingDownloadCaptures`.
 */
export function createCaptureHandlers(
  coordinator: Pick<DownloadCaptureCoordinator, 'resolve' | 'listPending'>
): { commands: CommandHandlerMap; queries: QueryHandlerMap } {
  return {
    commands: {
      [Commands.ResolveDownloadCapture]: async (
        raw: unknown
      ): Promise<ResolveDownloadCaptureResult> => {
        const parsed = resolveDownloadCaptureRequestSchema.safeParse(raw)
        if (!parsed.success) return { ok: false }
        return {
          ok: coordinator.resolve(
            parsed.data.captureId,
            decisionFromRequest(parsed.data)
          ),
        }
      },
    },
    queries: {
      [Queries.ListPendingDownloadCaptures]: async (): Promise<
        DownloadCaptureRequest[]
      > => coordinator.listPending(),
    },
  }
}
