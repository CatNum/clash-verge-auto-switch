# Clash Verge Rev 多地区自动切换 · Windows x64

## 安装和升级

首次安装可使用[一句话安装](../README.md#一句话安装)，也可先按[配置指南](../docs/setup.md)适配当前订阅，再完成以下步骤。从旧版升级到分地区版本时，务必先用新版配置工具升级扩展，无需重新导入订阅。

1. 升级前先退出旧版监控。v1.3.2 及更早版本的进程名为 `US-Monitor.exe`。若原来有终端窗口，关闭该窗口即可。保留 Clash Verge Rev 和现有设置。
2. 完整解压运行包。在解压后的 `windows` 目录打开 PowerShell，执行一次 `./install.ps1`。使用当前桌面用户，无需管理员权限。
3. 打开 [监控页面](http://127.0.0.1:17896/)。在页面顶部选择「出口地区」并点「应用地区」。关闭页面后监控继续运行。已有同版本进程时，重复安装会复用它。

安装脚本将程序复制到 `%LOCALAPPDATA%\Programs\Clash-Verge-Auto-Switch\Clash-Verge-Auto-Switch.exe`，立即启动并验证面板端口归属。它会在当前用户的启动文件夹中创建 `Clash Verge Auto Switch.lnk`，直接指向该程序。升级时，安装脚本核实旧快捷方式指向原程序后，会将它备份到新版安装目录，避免重复启动。以后每次登录 Windows 时，监控会在后台启动，不弹终端。登录前不会运行，也不会改变 Clash Verge Rev 自身的启动设置。

直接双击运行包里的 `Clash-Verge-Auto-Switch.exe` 可以无窗口运行，但不会登记登录启动项。运行时不需要 Python 或 Go。

## 检查状态

- 在任务管理器的“详细信息”中查找 `Clash-Verge-Auto-Switch.exe`，在浏览器打开 [本机状态](http://127.0.0.1:17896/status) 检查节点是否就绪。
- 如果 Clash Verge Rev 尚未启动，监控每 10 秒重连一次本机控制接口。等待期间不会定时测速。
- 如果页面可访问但没有节点，请确认只有一个 Clash Verge Rev 实例，且当前订阅已正确配置。程序只使用本机 `verge-mihomo` 或带后缀的同名管道。
- 运行事件保存在 `%LOCALAPPDATA%\Clash-Verge-Auto-Switch\events.json`。从旧版本升级时继续使用已有的 `%LOCALAPPDATA%\Clash-US-Monitor` 数据目录。

## 从源码构建

使用 Go 1.23 或更高版本，在本目录运行 `build.cmd`。首次构建需要下载 go.mod 中的依赖。构建窗口仅用于测试和编译，日常启动使用编译出的 `Clash-Verge-Auto-Switch.exe`。
