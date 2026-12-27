# 安装与配置

1. [返回首页](../README.md)
2. [macOS 服务](../macos/README.md)
3. [Windows 服务](../windows/README.md)
4. [安装验证](verification.md)

首次安装分两步，先让当前订阅支持美国节点自动切换，再启动后台监控。已有可用的订阅扩展、只想升级监控程序时，直接看对应平台的服务说明。

## 安装前

- 在 macOS 或 Windows x64 上启动 Clash Verge Rev，激活含美国节点的订阅，使用规则模式。至少需要两个合格节点才能切换。
- 配置工具需要 Node.js 20+ 和 npm。配置完成后，后台监控不依赖 Node.js。macOS 还需开启服务模式并提供系统 Python 3。
- 建议开启统一延迟，关闭客户端自动延迟检测。监控程序只响应连接事件，客户端自身的测速选项由你控制。

使用 AI Agent 时，复制[首页的完整安装指令](../README.md#一句话安装)。只发网址可能只得到仓库介绍。Agent 需要读写本机文件并运行命令的权限，具体步骤见 [AGENTS.md](../AGENTS.md)。

## 1. 配置当前订阅

在仓库根目录执行预检。它只读取配置，显示匹配的节点数和需要重定向的规则数。

```sh
npm ci --ignore-scripts --no-audit --no-fund
node setup.cjs inspect
```

**安装会将原先指向主代理组的流量转到美国组。** 确认预检结果符合预期后再执行以下命令。重载可能短暂影响连接。

```sh
node setup.cjs install
node setup.cjs verify
```

`install` 备份当前订阅的专属扩展并合并脚本，通过本机控制接口热加载临时配置，随后删除临时文件。重复安装同一版本不会叠加脚本。请保存返回的 `backup` 编号。看到 `verified: true` 表示内核中的分组、节点和规则已通过校验。

## 2. 启动后台监控

| 平台 | 操作 |
| --- | --- |
| [macOS](../macos/README.md) | 在仓库根目录执行 `bash macos/install.sh`，由当前用户的 LaunchAgent 启动服务。 |
| [Windows x64](../windows/README.md) | 下载 [免编译包](https://github.com/CatNum/clash-verge-us-monitor/releases/download/v1.2.0/Clash-US-Windows-x64-v1.2.0.zip)，完整解压，在解压目录用 PowerShell 运行 `./windows/install.ps1`，登记当前用户登录自启。只双击 EXE 不会登记启动项。 |

打开[本机监控页面](http://127.0.0.1:17896/)检查当前节点。首次触发测速前，延迟可以为空。关闭浏览器不会停止后台监控。

## 工具如何识别订阅

- 工具读取当前用户的 `profiles.yaml`，从 `current` 找到启用的本地或远程订阅，再通过 `option.script` 定位专属扩展脚本。
- 节点来自 `proxies` 和未配置过滤或覆盖的 inline provider。根据 🇺🇸、美国、美國、US、USA、United States 及常见美国城市等名称匹配，未核验服务器地理位置。
- 工具优先识别规则实际使用的常见主组名，如「节点选择」「代理选择」「PROXY」。无法唯一确定时参考 MATCH 或 FINAL 的目标组。只替换指向所选主组的规则，保留 DIRECT、REJECT 和其他分组。
- `🇺🇸 美国节点`、`♻️ 美国自动故障转移` 和 `US-OnDemand` 由项目创建，订阅中无需预先存在。已有同名对象时不会直接覆盖。
- 旧版原样脚本可以升级。预检不会执行本机脚本。客户端加载订阅时先执行已有的自定义逻辑，再适配返回的配置。更新订阅会重新匹配节点，切换到另一份订阅后需重新配置。

## 识别失败时

| 情况 | 处理方式 |
| --- | --- |
| 配置目录不标准 | 给命令追加 `--dir "实际目录"`。 |
| 分组或节点命名特殊 | 预检和安装时使用相同的 `--group "主分组名"` 或 `--keyword "节点标记"`。标记按不区分大小写的子串匹配，替代默认地区识别。安装后会记住选项。 |
| 只有远程或文件 provider、脚本被多个订阅共用、名称冲突 | 自动写入会停止。先检查订阅结构，避免替换整个订阅或全局脚本。自定义脚本大幅改变路由时需在本机单独适配。 |
| 无法热加载 | 核对预检结果后，可用 `node setup.cjs apply` 单独写入扩展。在客户端重新激活订阅，再执行 `node setup.cjs verify`。也可用 `node setup.cjs activate` 单独热加载。 |
| 手动选中了某个节点 | 监控会暂停自动选点。要恢复自动切换，请在「美国节点」中选择「美国自动故障转移」。 |

## 备份与恢复

- 原脚本保存在 Clash 数据目录的 `us-monitor/setup-backups/编号/`。安装失败时工具会尝试恢复原脚本。手动回滚时在同一订阅上执行 `node setup.cjs restore --backup 编号`，然后重新激活该订阅。程序不会覆盖回滚前另行编辑的脚本。
- 备份和日志保存在本机，不会跨设备同步。不要上传订阅 URL、凭据、内核密钥、原始配置或私人备份。监控只使用本机控制接口，无需开启局域网访问。
- 自动安装不会套用仓库中的 `rules.yaml`、`settings-reference.yaml` 或 `global-merge.yaml`，也不会改动 TUN、DNS、系统代理或客户端测速选项。只想手动添加扩展时，可在客户端中使用对应平台的 `clash-verge/profile.js`。已有自定义脚本时请用合并工具。
