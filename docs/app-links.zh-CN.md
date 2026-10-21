# 通过链接打开 KAROX

KAROX 桌面应用支持 `karox://` 链接。链接可以打开页面或预填新建任务草稿，不会自动创建下载、暂停或恢复任务、安装插件，也不会访问外部指定的本地路径。请在 KAROX 内检查并提交下载。

旧的 `motrix://` 协议仍然可用，行为与 `karox://` 完全相同，因此现有的书签、脚本和网页无需修改。KAROX 不会向操作系统注册 `motrix://`，也不会生成该类链接，因此不会抢占独立安装的 Motrix 所使用的协议。新链接请使用 `karox://`。

## 支持的链接

| 链接 | 行为 |
| --- | --- |
| `karox://` | 显示主窗口，保留当前页面 |
| `karox://downloads` | 全部下载 |
| `karox://downloads/active` | 活动下载 |
| `karox://downloads/completed` | 已完成下载 |
| `karox://downloads/error` | 错误下载 |
| `karox://task-list` | 活动下载（v1 别名） |
| `karox://task-list?status=all` | 全部下载；也支持 `active`、`completed` 和 `error` |
| `karox://settings` 或 `karox://preferences` | 设置 |
| `karox://about` | 设置中的关于 |
| `karox://new-task` | 空白链接草稿 |
| `karox://new-task?uri=…` | 预填一个通过校验的 HTTP、HTTPS、FTP 或 Magnet 地址 |
| `karox://new-bt-task` | 种子草稿；在 KAROX 内选择文件 |
| `karox://plugins/<id>` | 插件详情；安装仍需应用内授权 |
| `karox://tasks/<id>` | 使用 KAROX 任务 ID 打开已有任务详情；任务不可用时回到全部下载 |

`task-list` 的旧参数 `status=waiting` 会打开活动下载并说明分类已调整；`status=stopped` 会打开全部下载，并说明已完成和错误现为两个分类。未知状态会打开全部下载并提示分类无效。打开下载列表时，会清除之前的关键词、类型筛选、选中项和任务详情。

## 对嵌套地址编码一次

```js
const link = `karox://new-task?uri=${encodeURIComponent(downloadUrl)}`
```

对完整源地址编码，包括查询参数和片段。KAROX 仅解码外层一次，保留源地址自身的百分号编码。任务和插件 ID 也应使用 `encodeURIComponent` 编码。协议和命令名不区分大小写，ID 和下载地址保留原有大小写。允许一个末尾斜杠。

查询参数仅允许 `new-task` 的 `uri` 和 `task-list` 的 `status`。重复参数、错误编码、外层 URL 的认证信息、端口、片段及超过 64 KiB 的链接会被拒绝。源地址必须通过现有下载源校验，包括 16 KiB 长度限制。链接不接受多个源地址、cURL 命令或本地路径。

## 与 v1 的差异

`mo://` 已停用，KAROX 不会注册该协议。如果旧系统关联仍将此链接传给 KAROX，应用会显示停用提示，不执行链接命令。KAROX 不会移除或改动属于其他应用的关联。

`pause-all-task`、`resume-all-task` 和 `reveal-in-folder` 已停用，请使用 KAROX 内的对应控件。

不再支持 `silent`、`dir`、`out`、`allProxy`、`split`、`cookie`、`authorization`、`userAgent`、`referer`、`torrent`、`selectFile`、`type`、`path` 和 `gid` 等旧参数。包含不支持参数的链接会整体拒绝，不会静默转成只执行一部分的请求。未知命令和错误链接会显示提示，不执行操作。

直接打开 `magnet:` 链接和 `.torrent` 文件关联保留现有行为。浏览器扩展及其他经过认证的集成继续使用已有 API。本规范适用于桌面应用链接，不是 KAROX 服务端的 HTTP 路由。
