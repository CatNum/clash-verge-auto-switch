# Clash Verge Rev 美国节点监控

只在美国节点连接慢或拨号失败时复测，**不做周期测速**。需要换节点时优先选低倍率节点，本机面板会记录切换原因和前后延迟。

## 一句话安装

先在 Clash Verge Rev 中启用含美国节点的订阅，选择规则模式。把下面这句话发给能操作本机的 AI Agent，无需提供订阅链接或密码。

```text
帮我安装并自动配置 https://github.com/CatNum/clash-verge-us-monitor
```

安装会备份当前订阅的扩展脚本，**将原本指向主代理组的流量转到美国组**，保留直连和其他分流规则。监控随用户登录在后台启动。

## 运行实例

这一小时内自动切换了 **3 次**。15:48，西雅图 03 复测为 **742 ms**，程序切到洛杉矶 01（**182 ms**）。下图是实际监控页面，使用模拟数据演示。

![监控面板显示一小时内的三次切换及切换前后的节点和延迟](docs/screenshots/overview.png)

## 目录

1. [手动安装与配置](docs/setup.md)
2. [macOS 安装](macos/README.md)
3. [Windows x64 下载](https://github.com/CatNum/clash-verge-us-monitor/releases/download/v1.2.0/Clash-US-Windows-x64-v1.2.0.zip)
4. [打开本机面板](http://127.0.0.1:17896/)
5. [切换规则与异常排查](docs/switching.md)
6. [节点稳定性对比](docs/statistics.md)
7. [安装验证记录](docs/verification.md)
8. [AI Agent 安装指南](AGENTS.md)
