# 从 Motrix 迁移

[English](migrate-from-motrix.md)

KAROX 基于 Dr_rOot 的 [Motrix](https://github.com/agalwood/Motrix)，使用相同的
MIT 许可证发布。它是一个独立的应用：可以与 Motrix 并存安装，使用自己的配置
目录，也不会改动你的 Motrix 安装。本文说明哪些内容会被带过来、哪些情况会被
跳过，以及 KAROX 仍然识别哪些 Motrix 名称。

## 桌面端：自动复制配置目录

首次启动时，KAROX 会把你的 Motrix 配置目录（设置、下载任务、队列和已安装的
插件）复制到自己的配置目录中，无需手动导出或导入。

| 平台 | 读取的 Motrix 配置目录 | 写入的 KAROX 配置目录 |
| --- | --- | --- |
| Windows | `%APPDATA%\Motrix` | `%APPDATA%\KAROX` |
| macOS | `~/Library/Application Support/Motrix` | `~/Library/Application Support/KAROX` |
| Linux | `~/.config/Motrix`（或 `~/.config/motrix`） | `~/.config/KAROX` |

复制遵循以下规则：

- **你的 Motrix 数据不会被修改。** KAROX 只读取 Motrix 配置目录。复制成功后，
  KAROX 可能会在 Motrix 目录中写入一个很小的说明文件 `MIGRATED_TO_KAROX.txt`；
  Motrix 仍可照常使用该目录。
- **Motrix 正在运行时不会复制。** KAROX 会正常启动，并提示 Motrix 仍在运行，
  不会导入任何内容。请先退出 Motrix，再重新启动 KAROX 以导入下载和设置。
- **只会复制一次，且只复制到未使用的配置目录。** 如果 KAROX 配置目录中已有
  数据，KAROX 绝不会把 Motrix 数据合并进去。请在创建自己的下载之前先启动
  KAROX，或继续使用 KAROX 中已有的数据。
- **复制失败不会留下半成品。** KAROX 先在暂存目录中组装副本，再一步切换。

### 何时跳过复制

在以下情况下，KAROX 不会导入 Motrix 配置目录：

- Snap 包：沙箱把配置保存在 snap 自己的数据目录中，无法访问其他应用的数据；
- Flatpak 包（`io.github.Karo_02.KAROX`）：原因相同，见
  [Flatpak 安装](flatpak.zh-CN.md)；
- Windows 应用商店（MSIX）版本：它使用按包隔离的数据容器；
- 通过 `KAROX_USER_DATA`（或已弃用的 `MOTRIX_USER_DATA`）指定了自定义配置目录。

这些情况下 KAROX 会以全新的配置启动。请重新添加下载任务，或手动复制所需文件。

## Server 与 Docker

Server 不会导入任何内容，而是原样读取你现有的 `/data` 目录。镜像、Compose 文件
和变量重命名请参阅
[从 Motrix Server 迁移](docker-server.zh-CN.md#从-motrix-server-迁移)。

## KAROX 仍然接受的名称

| Motrix 名称 | 在 KAROX 中的状态 |
| --- | --- |
| `motrix://` 链接 | 仍可使用，处理方式与 `karox://` 相同。KAROX 不会注册或生成 `motrix://`。见[从链接打开 KAROX](app-links.zh-CN.md)。 |
| `MOTRIX_*` 环境变量 | 作为 `KAROX_*` 的弃用别名读取；两者同时设置时以 `KAROX_*` 为准。 |
| `motrix-admin`（Server CLI） | 镜像中保留，作为 `karox-admin` 的包装。 |
| `.motrix` 未完成下载后缀 | 恢复、完成和清理时仍识别已有的未完成文件；新文件使用 `.karox`。 |
| 官方 Motrix 浏览器扩展 | 仍受支持，同时也提供 [`packages/extension`](../packages/extension/README.zh-CN.md) 中的 KAROX 扩展。配对协议标识保留 `motrix-bridge` 名称，见 [bridge-pairing-protocol.zh-CN.md](bridge-pairing-protocol.zh-CN.md)。 |
| 插件（`motrix-plugin.json`、`@motrix/*` 软件包、`engines.motrix`） | 保持不变，现有插件和插件注册表继续可用。 |

## 更新与下载

KAROX 的更新来自 [Karo-02/KAROX 的 GitHub Releases](https://github.com/Karo-02/KAROX/releases)。
它不会从 Motrix 更新，也不会覆盖安装到 Motrix 上。请确认下载任务和设置已出现
在 KAROX 中之后，再卸载 Motrix。
