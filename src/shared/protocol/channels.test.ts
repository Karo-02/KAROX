import { describe, expect, it } from 'vitest'
import { Commands } from './commands'
import { Events } from './events'
import { Queries } from './queries'

describe('protocol channels', () => {
  it('keeps every command, query, and event channel unique', () => {
    const channels = [
      ...Object.values(Commands),
      ...Object.values(Queries),
      ...Object.values(Events),
    ]
    expect(new Set(channels).size).toBe(channels.length)
  })

  it('names the download queue and capture channels', () => {
    expect({
      CreateQueue: Commands.CreateQueue,
      UpdateQueue: Commands.UpdateQueue,
      DeleteQueue: Commands.DeleteQueue,
      StartQueue: Commands.StartQueue,
      StopQueue: Commands.StopQueue,
      AssignTasksToQueue: Commands.AssignTasksToQueue,
      MoveQueueEntries: Commands.MoveQueueEntries,
      RemoveTasksFromQueue: Commands.RemoveTasksFromQueue,
      SetTaskDescription: Commands.SetTaskDescription,
      ResolveDownloadCapture: Commands.ResolveDownloadCapture,
      PickOpenPath: Commands.PickOpenPath,
    }).toEqual({
      CreateQueue: 'command:createQueue',
      UpdateQueue: 'command:updateQueue',
      DeleteQueue: 'command:deleteQueue',
      StartQueue: 'command:startQueue',
      StopQueue: 'command:stopQueue',
      AssignTasksToQueue: 'command:assignTasksToQueue',
      MoveQueueEntries: 'command:moveQueueEntries',
      RemoveTasksFromQueue: 'command:removeTasksFromQueue',
      SetTaskDescription: 'command:setTaskDescription',
      ResolveDownloadCapture: 'command:resolveDownloadCapture',
      PickOpenPath: 'command:pickOpenPath',
    })
    expect({
      ListQueues: Queries.ListQueues,
      GetTaskDescription: Queries.GetTaskDescription,
      ProbeDownloadUrl: Queries.ProbeDownloadUrl,
      ListPendingDownloadCaptures: Queries.ListPendingDownloadCaptures,
    }).toEqual({
      ListQueues: 'query:listQueues',
      GetTaskDescription: 'query:getTaskDescription',
      ProbeDownloadUrl: 'query:probeDownloadUrl',
      ListPendingDownloadCaptures: 'query:listPendingDownloadCaptures',
    })
    expect({
      QueuesChanged: Events.QueuesChanged,
      QueueCompleted: Events.QueueCompleted,
      DownloadCaptureRequested: Events.DownloadCaptureRequested,
      DownloadCaptureSettled: Events.DownloadCaptureSettled,
    }).toEqual({
      QueuesChanged: 'event:queuesChanged',
      QueueCompleted: 'event:queueCompleted',
      DownloadCaptureRequested: 'event:downloadCaptureRequested',
      DownloadCaptureSettled: 'event:downloadCaptureSettled',
    })
  })

  it('names the link picker channels', () => {
    expect({
      ResolveLinkBatch: Commands.ResolveLinkBatch,
      OfferLinkBatch: Commands.OfferLinkBatch,
      ListPendingLinkBatches: Queries.ListPendingLinkBatches,
      ProbeLinkBatchItems: Queries.ProbeLinkBatchItems,
      LinkBatchRequested: Events.LinkBatchRequested,
      LinkBatchSettled: Events.LinkBatchSettled,
    }).toEqual({
      ResolveLinkBatch: 'command:resolveLinkBatch',
      OfferLinkBatch: 'command:offerLinkBatch',
      ListPendingLinkBatches: 'query:listPendingLinkBatches',
      ProbeLinkBatchItems: 'query:probeLinkBatchItems',
      LinkBatchRequested: 'event:linkBatchRequested',
      LinkBatchSettled: 'event:linkBatchSettled',
    })
  })
})
