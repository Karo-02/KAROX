import { queueHostCapabilitiesSchema } from '@shared/schemas/download-queue'
import { describe, expect, it, vi } from 'vitest'
import { createServerQueueHostActions } from './queue-host-actions'

function setup() {
  const authorizeDirectory = vi.fn(async (requested: string) => ({
    path: requested,
    canonicalPath: `/srv/downloads/${requested.split('/').pop()}`,
    rootPath: '/srv/downloads',
  }))
  return {
    authorizeDirectory,
    host: createServerQueueHostActions({ pathPolicy: { authorizeDirectory } }),
  }
}

describe('server queue host actions', () => {
  it('reports no power actions and no openPath', () => {
    const { host } = setup()
    const capabilities = host.capabilities()
    expect(queueHostCapabilitiesSchema.parse(capabilities)).toEqual({
      powerActions: [],
      openPath: false,
    })
    capabilities.powerActions.push('shutdown')
    expect(host.capabilities().powerActions).toEqual([])
    expect(host.openPath).toBeUndefined()
    expect(host.requestPowerAction).toBeUndefined()
  })

  it('resolves directories through the server download path policy', async () => {
    const { host, authorizeDirectory } = setup()
    await expect(host.resolveDirectory('/srv/downloads/movies')).resolves.toBe(
      '/srv/downloads/movies'
    )
    expect(authorizeDirectory).toHaveBeenCalledWith('/srv/downloads/movies')
  })

  it('propagates policy rejections', async () => {
    const { host, authorizeDirectory } = setup()
    authorizeDirectory.mockRejectedValueOnce(new Error('outside allowed root'))
    await expect(host.resolveDirectory('/etc')).rejects.toThrow(
      'outside allowed root'
    )
  })
})
