# KAROX

[English](README.md) | 简体中文

KAROX 是面向桌面以及家庭服务器/NAS 的下载管理器。它基于 aria2 下载 HTTP、
HTTPS、FTP、BitTorrent 和磁力链接，既可以作为 Electron 桌面应用运行，也可以
在 Docker 中作为 Node/Web 服务端运行。

KAROX 基于 Dr_rOot 的 [Motrix](https://github.com/agalwood/Motrix)。

## 功能

- **带调度器的下载队列。** 将下载组织到命名队列中，每个队列都有独立的计划、
  速度限制、并发数、重试次数和完成操作。见[下载队列](docs/queues.zh-CN.md)。
- **链接捕获对话框。** 从剪贴板、Web 界面粘贴、浏览器扩展或 `karox://` 链接捕获
  的链接会打开下载文件信息对话框，让你在下载开始前核对名称、大小和目标队列。
- **链接批次。** 浏览器扩展可以一次向应用内的链接选择器提供最多 2000 个链接，
  由你选择要下载哪些。
- **浏览器扩展。** [`packages/extension`](packages/extension/README.zh-CN.md) 中
  的 KAROX 扩展可从基于 Chromium 的浏览器和 Firefox 发送下载。官方 Motrix
  浏览器扩展仍保持兼容。
- **桌面端与 Docker/Web 服务端。** 同一套界面既运行在 Electron 应用中，也可通过
  浏览器连接 Docker Server，适合 NAS 和家庭服务器。
- **插件。** 沙箱插件可以解析 URL，并在下载完成时重命名文件。见
  [插件 Hook 运行时规范](docs/plugin-hook-runtime.zh-CN.md)。
- **应用链接。** `karox://` 链接可以打开页面或预填新建任务草稿；见
  [从链接打开 KAROX](docs/app-links.zh-CN.md)。

## 安装

从 [GitHub Releases](https://github.com/Karo-02/KAROX/releases) 下载适合你系统的
安装包。KAROX 也通过同一处发布进行自动更新。

| 系统 | 安装包 |
| --- | --- |
| Windows | NSIS 安装程序、ZIP（x64） |
| macOS | 暂未提供 |
| Linux | AppImage、`.deb`、`.rpm`、`.pacman`（x64、arm64）；见 [Arch Linux](docs/arch-linux.zh-CN.md) |
| Flatpak | 随发布附带的 `.flatpak` 包；见 [Flatpak 安装](docs/flatpak.zh-CN.md) |

## Docker 快速开始

KAROX Server 以 `ghcr.io/karo-02/karox-server` 发布，支持 `linux/amd64` 和
`linux/arm64`。以下命令使用 bind mount 版 Compose 文件
[`compose.yaml`](compose.yaml)；包含 Synology DSM 7、fnOS、反向代理和 HTTPS 的
完整指南见 [Docker Server 部署](docs/docker-server.zh-CN.md)。

```bash
curl -fsSLO https://raw.githubusercontent.com/Karo-02/KAROX/main/compose.yaml
mkdir -p karox-data downloads

# 使用专用的非 root 账户；以下命令使用当前用户。
export KAROX_UID="$(id -u)"
export KAROX_GID="$(id -g)"
chown "$KAROX_UID:$KAROX_GID" karox-data downloads

export KAROX_PUBLIC_URL='http://nas.example.lan:8080'
docker compose pull server
docker compose up -d --wait
```

打开 `KAROX_PUBLIC_URL` 指定的地址，并用 `karox-data/operator-token` 中的 operator
token 解锁 Web 界面。若浏览器扩展显示了配对码，请执行以下命令批准：

```bash
docker compose exec server karox-admin pairing approve ABCD-EFGH
```

现有脚本可以继续调用兼容包装，例如
`docker compose exec server motrix-admin pairing approve ABCD-EFGH`。

## 从 Motrix 迁移

桌面应用首次启动时会把你的 Motrix 配置目录复制到自己的配置目录中。Motrix 正在
运行时不会复制，也绝不会修改 Motrix 的数据；Snap、Flatpak 和 Windows 应用商店
版本会跳过复制。`motrix://` 链接、`MOTRIX_*` 环境变量和 `motrix-admin` 命令仍然
可用。详见[从 Motrix 迁移](docs/migrate-from-motrix.zh-CN.md)；Docker 部署请见
[从 Motrix Server 迁移](docs/docker-server.zh-CN.md#从-motrix-server-迁移)。

## 参与贡献与社区治理

提交 Issue 或 Pull Request 前，请阅读 [CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md)（含 **DCO 1.1 开发者原创声明**）以及我们的社区规范：
- 安全问题请按 [SECURITY.zh-CN.md](SECURITY.zh-CN.md) 私下报告；
- 一般支持问题与版本记录见 [SUPPORT.md](SUPPORT.md) 与 [CHANGELOG.md](CHANGELOG.md)；
- 参与项目须遵守[行为准则](CODE_OF_CONDUCT.zh-CN.md)。

## 版权、商标与许可证

- **版权声明**：Copyright © 2026-present [Karo](https://github.com/Karo-02) · Copyright © 2018-present Dr_rOot (Motrix)
- **桌面端、服务端与扩展代码**：采用 [MIT 许可证](LICENSE)发布（完整法律声明见 [NOTICE](NOTICE)）。
- **KAROX 原生原创子系统（`crates/karox-core` 与 `apps/karox-flutter`）**：适用 **`MIT OR Apache-2.0`** 双重许可（[MIT 许可证](LICENSE) / [Apache 2.0 许可证](LICENSE-APACHE)），包含完整的版权、专利、商标保护与免责条款。
- **品牌与商标规范**：`KAROX` 名称、徽标与官方标识受 [TRADEMARKS.md](TRADEMARKS.md) 保护。
- **第三方许可合规**：基于 Dr_rOot 的 Motrix（Based on Motrix by Dr_rOot）；不受 MIT/Apache 许可覆盖的第三方素材及依赖见 [THIRD_PARTY_NOTICES.zh-CN.md](THIRD_PARTY_NOTICES.zh-CN.md)。
