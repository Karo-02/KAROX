import { describe, expect, it } from 'vitest'
// @ts-expect-error -- JavaScript release script intentionally has no declarations
import {
  CONTAINER_LABELS,
  CONTAINER_REPOSITORIES,
  containerImageTags,
  resolveContainerLabels,
  resolveContainerReleaseMetadata,
} from '../../scripts/container-release-metadata.mjs'

describe('container release metadata', () => {
  it('promotes a stable SemVer release through the documented aliases', () => {
    expect(resolveContainerReleaseMetadata('2.3.4')).toEqual({
      version: '2.3.4',
      prerelease: false,
      immutableTag: '2.3.4',
      floatingTags: ['2.3', '2', 'stable', 'latest'],
    })
  })

  it('keeps prereleases off every stable floating alias', () => {
    expect(resolveContainerReleaseMetadata('2.3.4-beta.2')).toEqual({
      version: '2.3.4-beta.2',
      prerelease: true,
      immutableTag: '2.3.4-beta.2',
      floatingTags: [],
    })
  })

  it.each(['2.3.4+build.1', '2.3.4-rc.1', '2.3.4-nightly.1'])(
    'rejects image version %s outside the release contract',
    (version) => {
      expect(() => resolveContainerReleaseMetadata(version)).toThrow()
    }
  )

  it('expands the immutable tag for GHCR only', () => {
    expect(containerImageTags(['2.3.4'])).toEqual([
      `${CONTAINER_REPOSITORIES.ghcr}:2.3.4`,
    ])
  })

  it('publishes to the KAROX GHCR repository and no other registry', () => {
    expect(CONTAINER_REPOSITORIES).toEqual({
      ghcr: 'ghcr.io/karo-02/karox-server',
    })
  })

  it('labels the image with the KAROX Server identity and repository', () => {
    expect(CONTAINER_LABELS).toMatchObject({
      'org.opencontainers.image.title': 'KAROX Server',
      'org.opencontainers.image.source': 'https://github.com/Karo-02/KAROX',
      'org.opencontainers.image.documentation':
        'https://github.com/Karo-02/KAROX/blob/main/docs/docker-server.md',
    })
    expect(JSON.stringify(CONTAINER_LABELS)).not.toMatch(/motrix/i)
  })

  it('emits complete OCI source identity labels', () => {
    const revision = 'a'.repeat(40)
    expect(resolveContainerLabels({ revision, version: '2.3.4' })).toEqual({
      ...CONTAINER_LABELS,
      'org.opencontainers.image.revision': revision,
      'org.opencontainers.image.version': '2.3.4',
    })
  })

  it.each(['abc123', 'A'.repeat(40), 'a'.repeat(39), `${'a'.repeat(40)}\n`])(
    'rejects unsafe revision %j',
    (revision) => {
      expect(() =>
        resolveContainerLabels({ revision, version: '2.3.4' })
      ).toThrow(/full lowercase SHA/)
    }
  )
})
