# Clash Verge Rev 美国节点监控

## 目录

1. [一句话安装](#一句话安装)
2. [安装后如何选节点](#安装后如何选节点)
3. [运行实例](#运行实例)
4. [手动安装与配置](docs/setup.md)
5. [macOS 安装](macos/README.md)
6. [Windows x64 下载](https://github.com/CatNum/clash-verge-us-monitor/releases/download/v1.2.0/Clash-US-Windows-x64-v1.2.0.zip)
7. [打开本机面板](http://127.0.0.1:17896/)
8. [切换规则与异常排查](docs/switching.md)
9. [节点稳定性对比](docs/statistics.md)
10. [安装验证记录](docs/verification.md)
11. [AI Agent 安装指南](AGENTS.md)

## 一句话安装

本机已安装 Clash Verge Rev 并导入含美国节点的订阅后，把下面这句话发给能操作本机的 AI Agent。无需提供订阅链接或密码。

```text
帮我安装并自动配置 https://github.com/CatNum/clash-verge-us-monitor 这个项目，安装完成后直接展示仓库里的选点标注图，只教我在 Clash Verge Rev 中自动切换和手动选点，不介绍数据统计。
```

Agent 会按需启动客户端、选用合适的订阅并切到规则模式。优先沿用当前订阅，有多个合适的备选时再请你选择。

安装会备份所选订阅的扩展脚本，**将原本指向主代理组的流量转到美国组**，保留直连和其他分流规则。监控随用户登录在后台启动。

在 [macOS 隔离测试](docs/verification.md#客户端未启动时的一句话安装)中，客户端未启动、含美国节点的订阅未启用且处于全局模式，Agent 仍凭一句话完成了安装和配置。

## 安装后如何选节点

打开 Clash Verge Rev，保持「规则」模式，在首页找到「当前节点」。如果两个选项已经和图中一致，自动切换已启用，无需再点。

[![选点图解。① 代理组选「🇺🇸 美国节点」。② 节点选「♻️ 美国自动故障转移」。③ 选择具体节点会暂停自动切换，重新选择自动项即可恢复。](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-us-monitor@f898375b7d84253cf72e7234dbcf5e0edaff76d5/docs/screenshots/node-selection.png)](docs/screenshots/node-selection.png)

[查看标注原图](docs/screenshots/node-selection.png) · 首页没有「当前节点」卡片时，可在「代理」页展开「🇺🇸 美国节点」组进行选择。

## 运行实例

只在美国节点连接慢或拨号失败时复测，**不做周期测速**。需要换节点时优先选低倍率节点，本机面板会记录切换原因和前后延迟。

以下截图来自实际监控页面，使用模拟数据。若图片加载失败，可[下载仓库 ZIP](https://github.com/CatNum/clash-verge-us-monitor/archive/refs/heads/main.zip)，解压后打开 `docs/screenshots/`。

### 回看每一次切换

这一小时内自动切换了 **3 次**。点选折线图上的蓝点，可以逐次查看详情。15:48，西雅图 03 复测为 **742 ms**，新选中的洛杉矶 01 测得 **182 ms**。

[![切换总览，折线图标出三次切换和切换前后的节点延迟](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-us-monitor@9b272841409ab09b5564b02c4dcb33c7fa4d2127/docs/screenshots/overview.png)](docs/screenshots/overview.png)

### 查清为什么保留原节点

15:53，洛杉矶 01 的主测速请求超时。备用目标复核为 **216 ms**，程序保留了当前节点。事件日志同时记录了两次测速的结果。

[![最近事件，主测速超时后备用测速达标，监控保留洛杉矶 01](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-us-monitor@9b272841409ab09b5564b02c4dcb33c7fa4d2127/docs/screenshots/events.png)](docs/screenshots/events.png)

### 对比过去 24 小时的稳定性

把「节点稳定性」单独切到 **24 小时**，上方折线图仍保留原来的一小时。点击洛杉矶 01 的柱条，可以看到 69 次复测中有 67 次达标、2 次超限。

[![五个节点的复测达标率柱状图，洛杉矶 01 达标率为 97.1%](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-us-monitor@9b272841409ab09b5564b02c4dcb33c7fa4d2127/docs/screenshots/stability.png)](docs/screenshots/stability.png)

### 看哪些节点偶尔会变慢

圣何塞 02 和西雅图 03 的延迟中位数只差 7 ms。切到列表看 P90，两者相差 **22.2 ms**。P90 表示约九成成功测速的延迟不超过这个值。

[![节点列表，展示切入次数、样本数、失败次数、中位数、波动幅度和 P90](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-us-monitor@9b272841409ab09b5564b02c4dcb33c7fa4d2127/docs/screenshots/comparison.png)](docs/screenshots/comparison.png)
