import { analyzeDownloadInput } from '@shared/lib/download-source-input'
import {
  type AddTaskIntent,
  type AddTaskSource,
  type AddTaskUrlParams,
  addTaskUrlParamsSchema,
} from '@shared/schemas/add-task'

/**
 * How the form presents itself: the plain "New task" dialog, or IDM's
 * "Download file info" capture dialog for a link that arrived from the
 * clipboard, a browser extension or a deep link. Presentation only; none of
 * these fields are form values.
 */
export interface AddTaskPresentation {
  intent: AddTaskIntent
  /** Set when a browser capture awaits the user's decision. */
  captureId?: string
  source?: AddTaskSource
  /** Size reported by the producer, shown until a probe answers. */
  sizeBytes?: number
}

export const DEFAULT_ADD_TASK_PRESENTATION: AddTaskPresentation = Object.freeze(
  { intent: 'add' }
)

/** Parsed (not producer-side) URL parameters; defaults already applied. */
export type ParsedAddTaskParams = ReturnType<
  typeof addTaskUrlParamsSchema.parse
>

export function presentationFromParams(
  params: Pick<
    ParsedAddTaskParams,
    'intent' | 'captureId' | 'source' | 'sizeBytes'
  >
): AddTaskPresentation {
  return {
    intent: params.intent,
    ...(params.captureId === undefined ? {} : { captureId: params.captureId }),
    ...(params.source === undefined ? {} : { source: params.source }),
    ...(params.sizeBytes === undefined ? {} : { sizeBytes: params.sizeBytes }),
  }
}

export function parseAddTaskParams(
  params: AddTaskUrlParams
): ParsedAddTaskParams | null {
  const parsed = addTaskUrlParamsSchema.safeParse(params)
  return parsed.success ? parsed.data : null
}

/**
 * The one http(s)/ftp URL of a single-line draft, or null when the draft is
 * empty, has several lines, has an invalid line, or is a magnet link. Only
 * such a draft has a file size and a file name to show.
 */
export function singleFileUrl(urls: string | undefined): string | null {
  const lines = analyzeDownloadInput(urls ?? '')
  if (lines.length !== 1) return null
  const [line] = lines
  if (line.analysis.status !== 'accepted') return null
  return line.analysis.protocol === 'magnet' ? null : line.analysis.sourceUrl
}
