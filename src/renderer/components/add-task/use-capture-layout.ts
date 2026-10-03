import type { AddTaskFormValues } from '@shared/schemas/add-task'
import { useWatch } from 'react-hook-form'
import { singleFileUrl } from './add-task-presentation'
import { useAddTaskSession } from './add-task-session-context'

export interface CaptureLayout {
  /** The "download file info" presentation is active for the links tab. */
  capture: boolean
  /** The draft is one http(s)/ftp URL, so file name, size and description
   *  are promoted out of the advanced section. */
  fileInfo: boolean
  /** The URL to probe when `fileInfo`, otherwise null. */
  fileUrl: string | null
}

export function useCaptureLayout(): CaptureLayout {
  const { presentation } = useAddTaskSession()
  const tab = useWatch<AddTaskFormValues, 'tab'>({ name: 'tab' })
  const urls = useWatch<AddTaskFormValues, 'urls'>({ name: 'urls' })
  const capture = presentation.intent === 'capture' && tab === 'links'
  const fileUrl = capture ? singleFileUrl(urls) : null
  return { capture, fileInfo: fileUrl !== null, fileUrl }
}
