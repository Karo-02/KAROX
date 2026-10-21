import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()

async function text(file: string) {
  return readFile(path.join(ROOT, file), 'utf8')
}

describe('public Docker Server documentation', () => {
  it.each(['docs/docker-server.md', 'docs/docker-server.zh-CN.md'])(
    '%s covers the public NAS installation and lifecycle contract',
    async (file) => {
      const document = await text(file)

      for (const required of [
        'ghcr.io/karo-02/karox-server',
        'linux/amd64',
        'linux/arm64',
        'stable',
        'latest',
        'compose.yaml',
        'compose.named-volumes.yaml',
        'compose.reverse-proxy.env',
        '/data',
        '/downloads',
        'KAROX_UID',
        'KAROX_GID',
        'operator-token',
        'karox-admin pairing approve ABCD-EFGH',
        'KAROX_PUBLIC_URL',
        'KAROX_REMOTE_EXTENSION_ENABLED',
        'KAROX_REMOTE_EXTENSION_PUBLIC_URL',
        'KAROX_ALLOW_INSECURE_OPERATOR_HTTP',
        'KAROX_WEB_BIND_IP',
        'KAROX_MDXP_BIND_IP',
        'KAROX_BIND_IP',
        'KAROX_ARIA2_RPC_LISTEN_ALL',
        '.motrix-server-bridge-owner.json',
        'binding-insecure-mode',
        'docker compose down',
        '16800',
        '/mdxp/events',
        '/healthz',
        '/api/diagnostics',
        'DSM 7',
        'fnOS',
        'read-only',
        'HTTPS',
        'digest',
      ]) {
        expect(document, `${file} must mention ${required}`).toContain(required)
      }
      expect(document).not.toContain('docker compose up --build')
      expect(document).not.toContain('docker.io')
      expect(document).not.toContain('motrixapp/motrix-server')
      expect(document).toContain('MOTRIX_')
      expect(document).toContain('motrix-admin')
      expect(document).toContain(
        file.endsWith('zh-CN.md')
          ? '#已弃用的-motrix_-名称'
          : '#deprecated-motrix_-names'
      )
      expect(document).toContain(
        file.endsWith('zh-CN.md')
          ? '从 Motrix Server 迁移'
          : 'Migrating from Motrix Server'
      )
    }
  )

  it.each(['README.md', 'README.zh-CN.md'])(
    '%s uses the registry-first quick start',
    async (file) => {
      const document = await text(file)
      expect(document).toContain('docker compose pull server')
      expect(document).toContain('docker compose up -d --wait')
      expect(document).toContain('motrix-admin pairing approve ABCD-EFGH')
      expect(document).not.toContain('docker compose up --build')
    }
  )
})
