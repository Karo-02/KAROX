import {
  parseAddTaskParams,
  presentationFromParams,
} from '@renderer/components/add-task/add-task-presentation'
import { useAddTaskDialogStore } from '@renderer/components/add-task-dialog/use-add-task-dialog-store'
import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import {
  type AddTaskUrlParams,
  urlParamsToFormDefaults,
} from '@shared/schemas/add-task'
import type { AddTaskPrefill } from '@shared/schemas/show-add-task-window'

/**
 * Link-style prefill (`{ mode, url, intent, source, … }`), the shape the
 * desktop add-task window receives as `Events.SetAddTaskMode`, as opposed to
 * form values (`{ tab, urls, … }`).
 */
function isUrlParams(
  prefill: AddTaskPrefill | AddTaskUrlParams | undefined
): prefill is AddTaskUrlParams {
  return (
    prefill !== undefined &&
    !('tab' in prefill) &&
    ('mode' in prefill ||
      'url' in prefill ||
      'magnet' in prefill ||
      'intent' in prefill)
  )
}

/**
 * Open the AddTaskDialog (electron: separate window; web: in-page modal).
 * Optional prefill is forwarded as Events.SetAddTaskMode in electron and
 * as initial form values in web. Link-style prefill with `intent: 'capture'`
 * opens the "download file info" presentation.
 */
export async function openAddTaskDialog(
  prefill?: AddTaskPrefill | AddTaskUrlParams
): Promise<void> {
  if (__MOTRIX_TARGET__ === 'electron') {
    await transport.invoke(Commands.ShowAddTaskWindow, { prefill })
    return
  }
  const store = useAddTaskDialogStore.getState()
  if (isUrlParams(prefill)) {
    const params = parseAddTaskParams(prefill)
    if (params) {
      store.openWith(
        urlParamsToFormDefaults(params),
        undefined,
        presentationFromParams(params)
      )
    }
    return
  }
  store.openWith(prefill)
}
