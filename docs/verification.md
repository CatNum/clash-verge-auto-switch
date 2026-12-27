# 安装验证记录

[返回首页](../README.md) · [安装与配置](setup.md) · [监控实例](switching.md)

## macOS 隔离环境

测试开始时，环境中已安装 Clash Verge Rev，并准备了一份模拟订阅和自定义扩展。没有项目源码、项目依赖或监控服务。新开的 Codex Agent 只收到[首页的一句话安装指令](../README.md#一句话安装)，自行克隆了[测试版本](https://github.com/CatNum/clash-verge-us-monitor/commit/1f5fb593b24da95cc38da39552bada73f8092bd6)并完成安装。

- 从 7 个模拟节点中筛出 4 个美国节点，排除非美国节点和 0.5 倍节点。
- 重定向 3 条原主代理组规则，保留直连、其他分流规则和已有自定义脚本。
- 比对原脚本与备份，确认内容一致。读取运行中的内核，确认分组、节点顺序和实际规则均符合预期。
- 监控进程启动，页面和状态接口均返回 HTTP 200。再次预检无需重复写入。

测试使用真实的 Mihomo 内核和监控程序，系统服务管理和端口映射由隔离环境模拟。扩展及监听逻辑以 Clash Verge Rev 和 Mihomo v1.19.33 为基准，其他版本需核对控制接口和日志格式。

## Windows Server 2022

[查看 v1.2.0 的 GitHub Actions 运行记录](https://github.com/CatNum/clash-verge-us-monitor/actions/runs/52081285081) · [查看测试步骤](../.github/workflows/windows-monitor.yml)

Windows 测试机下载发布包、核对文件校验值，并验证以下行为。

- 程序使用 Windows 图形子系统，后台启动没有终端窗口。
- 重复运行安装脚本后，原进程继续运行，没有重复启动。
- 当前用户的登录快捷方式指向安装后的程序。结束测试进程后，使用该快捷方式可再次启动监控，状态接口返回 HTTP 200。

Windows 测试未连接真实的 Clash Verge 客户端。两项测试均未覆盖整机重启后的登录自启，也未评估真实节点的联网质量。

## 在仓库中运行检查

先按[安装说明](setup.md)安装 Node.js 依赖。以下命令使用测试数据，不要求修改当前订阅。

| 检查内容 | 仓库根目录下的命令 |
| --- | --- |
| 订阅识别、合并与回滚 | `node test-profile.cjs` 和 `node --test test-setup.cjs` |
| 时间范围、统计口径 | `node test-ranges.cjs` 和 `node test-statistics.cjs` |
| 柱状图和异常明细 | `node test-bars.cjs` 和 `node test-diagnostics.cjs` |

500 ms 触发和切换边界分别见 [macOS 测试](../macos/service/test_monitor.py) 和 [Windows 测试](../windows/service/monitor_test.go)。平台测试与构建步骤见 [macOS 说明](../macos/README.md) 和 [Windows 说明](../windows/README.md)。
