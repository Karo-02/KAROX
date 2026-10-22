import { describe, expect, it } from 'vitest'
// @ts-expect-error -- JavaScript release script intentionally has no declarations
import { resolveContainerPublicationState } from '../../scripts/container-publication-state.mjs'
// @ts-expect-error -- JavaScript release script intentionally has no declarations
import {
  CONTAINER_LABELS,
  CONTAINER_REPOSITORIES,
} from '../../scripts/container-release-metadata.mjs'

const VERSION = '2.3.4'
const REVISION = 'a'.repeat(40)
const DIGEST = `sha256:${'b'.repeat(64)}`

function snapshot(options?: {
  digest?: string
  revision?: string
  user?: string
  platforms?: string[]
}) {
  const platforms = options?.platforms ?? ['linux/amd64', 'linux/arm64']
  return {
    manifest: { digest: options?.digest ?? DIGEST },
    image: Object.fromEntries(
      platforms.map((platform) => [
        platform,
        {
          config: {
            User: options?.user ?? 'node',
            Labels: {
              ...CONTAINER_LABELS,
              'org.opencontainers.image.revision':
                options?.revision ?? REVISION,
              'org.opencontainers.image.version': VERSION,
            },
          },
        },
      ])
    ),
  }
}

describe('container publication state', () => {
  it('builds only when the immutable tag does not exist', () => {
    expect(
      resolveContainerPublicationState({
        ghcrSnapshot: null,
        revision: REVISION,
        version: VERSION,
      })
    ).toEqual({ action: 'build', digest: '' })
  })

  it('resumes an existing complete publication', () => {
    expect(
      resolveContainerPublicationState({
        ghcrSnapshot: snapshot(),
        revision: REVISION,
        version: VERSION,
      })
    ).toEqual({ action: 'resume', digest: DIGEST })
  })

  it.each([
    ['wrong revision', snapshot({ revision: 'c'.repeat(40) }), /conflicts/],
    ['root user', snapshot({ user: 'root' }), /default user is not node/],
    [
      'missing architecture',
      snapshot({ platforms: ['linux/amd64'] }),
      /missing linux\/arm64/,
    ],
  ])('refuses %s on an existing immutable tag', (_, ghcr, error) => {
    expect(() =>
      resolveContainerPublicationState({
        ghcrSnapshot: ghcr,
        revision: REVISION,
        version: VERSION,
      })
    ).toThrow(error)
  })

  it('names the GHCR repository in conflicts', () => {
    expect(() =>
      resolveContainerPublicationState({
        ghcrSnapshot: snapshot({ user: 'root' }),
        revision: REVISION,
        version: VERSION,
      })
    ).toThrow(CONTAINER_REPOSITORIES.ghcr)
  })

  it('rejects malformed release revisions before publication', () => {
    expect(() =>
      resolveContainerPublicationState({
        ghcrSnapshot: snapshot(),
        revision: 'abc123',
        version: VERSION,
      })
    ).toThrow(/full lowercase SHA/)
  })
})
