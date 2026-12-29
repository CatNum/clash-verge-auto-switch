# Clash Verge Rev 多地区自动切换

只在选定地区内自动换节点，支持美国、新加坡、英国等 12 个国家和地区。按订阅中的节点名称识别地区，无法保证真实出口位置或固定 IP。

## 目录

1. [一句话安装](#一句话安装)
2. [安装后如何选节点](#安装后如何选节点)
3. [运行实例](#运行实例)
   - [切换原因分析](#切换原因分析)
4. [手动安装与配置](docs/setup.md)
5. [macOS 安装](macos/README.md)
6. [Windows x64 下载](https://github.com/CatNum/clash-verge-auto-switch/releases/download/v1.3.3/Clash-Verge-Auto-Switch-Windows-x64-v1.3.3.zip)
7. [打开本机面板](http://127.0.0.1:17896/)
8. [切换规则与异常排查](docs/switching.md)
9. [节点稳定性对比](docs/statistics.md)
10. [安装验证记录](docs/verification.md)
11. [AI Agent 安装指南](AGENTS.md)

## 一句话安装

本机已安装 Clash Verge Rev 并导入含受支持地区节点的订阅后，把下面这句话发给能操作本机的 AI Agent。无需提供订阅链接或密码。

```text
帮我安装并自动配置 https://github.com/CatNum/clash-verge-auto-switch 这个项目，安装后请按顺序展示仓库里的三张完整窗口标注图，教我在 Clash Verge Rev 中切到规则模式、选择出口地区和对应节点组，再设置自动切换或手动固定节点，不介绍数据统计。
```

Agent 会按需启动客户端、选用合适的订阅并切到规则模式。优先沿用当前订阅，有多个合适的备选时再请你选择。

安装会备份所选订阅的扩展脚本，**将原本指向主代理组的流量转到所选地区组**，保留直连和其他分流规则。监控随用户登录在后台启动。

在 [macOS 隔离测试](docs/verification.md#客户端未启动时的一句话安装)中，客户端未启动、含美国节点的订阅未启用且处于全局模式，Agent 仍凭一句话完成了安装和配置。

## 安装后如何选节点

安装后对照下图检查即可，已选好的项目可以跳过。截图来自 macOS，卡片位置可能不同，请按卡片名称查找。点击图片可放大。

### 第一步　在首页开启规则模式

打开 Clash Verge Rev，点左侧 **首页**。找到 **代理模式** 卡片，点里面的 **规则**。按钮变蓝就选好了。左侧菜单里的「规则」用来查看规则列表，无需点它。

[![首页的代理模式卡片中，规则按钮显示为蓝色](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-auto-switch@d837f44c6010b0b3743e5ad8ee66ed1abe389a44/docs/screenshots/01-rule-mode.png)](docs/screenshots/01-rule-mode.png)

### 第二步　选择出口地区和对应的节点组

打开[本机监控页](http://127.0.0.1:17896/)，在顶部 **出口地区** 选择国家或地区，再点 **应用地区**。只列出订阅中已识别到节点的地区。下面演示从英国切到新加坡，点击前仍使用原节点。

[![出口地区选择新加坡，点击应用地区](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-auto-switch@8d777cee0668027db9db14c9ee039114b177829a/docs/screenshots/region.png)](docs/screenshots/region.png)

回到 Clash Verge Rev，按刚才选的地区操作。以下截图以美国为例。选择新加坡时，请选「🇸🇬 新加坡节点」和「♻️ 新加坡自动故障转移」，英国同理。

在首页找到 **当前节点** 卡片，点 **代理组** 右边的小三角，选择对应地区的节点组。如果已经选中，收起列表继续下一步。

[![展开当前节点卡片中的代理组列表，选择美国节点](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-auto-switch@d837f44c6010b0b3743e5ad8ee66ed1abe389a44/docs/screenshots/02-us-group.png)](docs/screenshots/02-us-group.png)

### 第三步　选择自动切换或手动固定

点 **节点** 右边的小三角。推荐选该地区的 **自动故障转移**，已选中就不用再点。想固定使用某个节点，直接选它的名字即可，自动切换会暂停。要恢复，选回同组里的 **自动故障转移**。

[![展开节点列表，红框 2 标记自动切换，红框 3 标记手动固定的示例节点](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-auto-switch@d837f44c6010b0b3743e5ad8ee66ed1abe389a44/docs/screenshots/03-node-choice.png)](docs/screenshots/03-node-choice.png)

如果首页没有「当前节点」卡片，点左侧 **代理**，展开对应的地区节点组，再按第三步选择。具体节点名称以你的订阅为准。

## 运行实例

只在慢建连或拨号失败时复测，**不做周期测速**。复测正常后，同一节点 60 秒内不再因慢建连复测，拨号失败仍可触发。点击图中任意测速点可查看触发原因。

以下截图来自实际监控页面，使用模拟数据。若图片加载失败，可[下载仓库 ZIP](https://github.com/CatNum/clash-verge-auto-switch/archive/refs/heads/main.zip)，解压后打开 `docs/screenshots/`。

### 回看每一次切换

这一小时内自动切换了 **3 次**。点选折线图上的蓝点，可以逐次查看详情。15:48，西雅图 03 复测为 **742 ms**，新选中的洛杉矶 01 测得 **182 ms**。

[![切换总览，折线图标出三次切换和切换前后的节点延迟](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-auto-switch@9b272841409ab09b5564b02c4dcb33c7fa4d2127/docs/screenshots/overview.png)](docs/screenshots/overview.png)

### 切换原因分析

打开[本机面板的「切换原因分析」](http://127.0.0.1:17896/#causes)，选择「24 小时」，就能查看哪些节点经常被切出，以及每次为什么切换。可同时按节点名称、检测触发原因和最终切换原因筛选。搜索会匹配原节点和新节点。

例如，一次连接耗时 823 ms，触发了复测。主测速超时，备用测速为 652 ms，超过 500 ms 阈值。此次切换的**触发原因**是「建连慢」，**最终切换原因**是「主测速失败，备用超限」。

| 视图 | 可以查看的内容 |
| --- | --- |
| 原因分布 | 两张环形图分别显示触发原因和最终切换原因的次数与占比。 |
| 切换原因趋势 | 按小时或天查看堆叠柱状图，点击柱子查看各类切换次数。 |
| 原节点切出对比 | 按原节点汇总切出次数、各类原因的次数和主要原因。 |
| 切换明细 | 逐次查看切换时间、原节点和新节点、触发原因、主备测速结果及新节点延迟。 |

仅统计监控确认成功的自动切换。旧记录缺少足够的测速明细时，最终原因显示为「无法判定」。查看统计只读取本机历史记录，不会触发测速或改变切换策略。

此功能已包含在 macOS 和 Windows 的当前源码中。Windows v1.3.3 免编译包尚未包含此功能，可按 [Windows 构建说明](windows/README.md) 从源码构建。

### 查清为什么保留原节点

15:53，洛杉矶 01 的主测速请求超时。备用目标复核为 **216 ms**，程序保留了当前节点。事件日志同时记录了两次测速的结果。

[![最近事件，主测速超时后备用测速达标，监控保留洛杉矶 01](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-auto-switch@9b272841409ab09b5564b02c4dcb33c7fa4d2127/docs/screenshots/events.png)](docs/screenshots/events.png)

### 对比过去 24 小时的稳定性

把「节点稳定性」单独切到 **24 小时**，上方折线图仍保留原来的一小时。点击洛杉矶 01 的柱条，可以看到 69 次复测中有 67 次达标、2 次超限。

[![五个节点的复测达标率柱状图，洛杉矶 01 达标率为 97.1%](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-auto-switch@9b272841409ab09b5564b02c4dcb33c7fa4d2127/docs/screenshots/stability.png)](docs/screenshots/stability.png)

### 看哪些节点偶尔会变慢

圣何塞 02 和西雅图 03 的延迟中位数只差 7 ms。切到列表看 P90，两者相差 **22.2 ms**。P90 表示约九成成功测速的延迟不超过这个值。

[![节点列表，展示切入次数、样本数、失败次数、中位数、波动幅度和 P90](https://cdn.jsdelivr.net/gh/CatNum/clash-verge-auto-switch@9b272841409ab09b5564b02c4dcb33c7fa4d2127/docs/screenshots/comparison.png)](docs/screenshots/comparison.png)
