import type { UrlProbeState } from '@renderer/hooks/use-url-probe'
import { createContext, type ReactNode, useContext } from 'react'
import {
  type AddTaskPresentation,
  DEFAULT_ADD_TASK_PRESENTATION,
} from './add-task-presentation'

export interface AddTaskSession {
  presentation: AddTaskPresentation
  /** The application's default save directory, once the host has reported it. */
  getAppDefaultSaveDir: () => string
  /** State of the file-info probe; idle outside the capture layout. */
  probe: UrlProbeState
}

const IDLE_SESSION: AddTaskSession = {
  presentation: DEFAULT_ADD_TASK_PRESENTATION,
  getAppDefaultSaveDir: () => '',
  probe: { status: 'idle' },
}

const AddTaskSessionContext = createContext<AddTaskSession>(IDLE_SESSION)

export function AddTaskSessionProvider({
  value,
  children,
}: {
  value: AddTaskSession
  children: ReactNode
}) {
  return (
    <AddTaskSessionContext.Provider value={value}>
      {children}
    </AddTaskSessionContext.Provider>
  )
}

export function useAddTaskSession(): AddTaskSession {
  return useContext(AddTaskSessionContext)
}
