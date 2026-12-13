# VedioFaster

通用网页视频连播与课程自动续播 Tampermonkey 脚本。不写死任何目标网址，通过实时解析网页 DOM 结构，在各类在线培训、网课与视频网站上自动完成全流程连播。

[安装或订阅 Tampermonkey 脚本](https://raw.githubusercontent.com/Simple53/VedioFaster/main/vediofaster.user.js) · [查看 GitHub Releases](https://github.com/Simple53/VedioFaster/releases)

## 核心特性

1. **通用网页结构识别（无硬编码网址）**
   - 自动发现页面中的 `<video>`（支持动态挂载、开放 Shadow DOM 与同源 `<iframe>`）。
   - 自动识别表格、列表、卡片网格等常见课程目录结构，通过状态文本（`学习中`、`未学习`、`继续学习` 等）或进度条/百分比（`< 100%`）区分未完成与已完成课程。
   - 自动拦截同源新标签页打开（`window.open` / `target="_blank"`），保持在当前标签页内连续学习，避免弹窗被拦截或丢失会话状态。

2. **并列菜单 / 标签页自动切换（必修课、选修课、拓展课等）**
   - 自动识别页面中的并列标签页与分类导航菜单（标准 ARIA `tablist`、常见组件库 Tabs、语义导航栏等）。
   - 当前菜单下的未完成课程全部学完后（含自动翻页），自动切换至下一个并列菜单（如「选修课」「拓展课」「专业课」「模块」等）继续播放，直至所有菜单课程全部学完。
   - 同时支持 SPA 局部切换与跨页 URL 跳转两种菜单模式。

3. **定时保活与自动刷新（防超时掉登录）**
   - 视频播放期间按设定间隔（默认 10 分钟，可在面板设置中切换 `关闭 / 5 / 10 / 15 / 30 分钟`）发起同源静默保活请求，不中断当前播放。
   - 处于目录/等待页时定时整页刷新以维持会话与同步最新进度。
   - 播放长时间卡顿无进度或返回目录后平台进度尚未刷新时，自动重试刷新恢复。

4. **浏览器缓存 Token 登录**
   - 已登录状态下自动快照当前站点的认证类 `localStorage`、`sessionStorage` 与可读 `Cookie`（仅保存在当前浏览器同源本地存储中，不上传外部服务器）。
   - 会话超时跳转登录页时，自动使用浏览器缓存 Token 恢复登录态并返回原学习页面继续播放（内置防死循环保护）。
   - 可点击面板右上角设置图标，手动点击「缓存当前 Token」或粘贴 Token / Cookie / JSON 后点击「Token 登录」。

## 使用方式

1. 安装 [Tampermonkey](https://www.tampermonkey.net/)，打开上方脚本链接并确认安装。
2. 打开任意视频页或课程目录页，点击右下角面板的「开始连播」。
3. 若浏览器限制有声自动播放，脚本会自动尝试静音启动；如仍需手势，点击播放器播放按钮即可。
4. 点击面板右上角齿轮图标可调整「定时保活刷新」间隔及使用「浏览器缓存 Token 登录」。
5. 点击「停止连播」可随时关闭自动化流程。

## 兼容范围与说明

- 支持具有可访问 HTML5 `<video>` 的页面、单页应用换源、同源 `<iframe>` 与开放 Shadow DOM。
- 跨源 `<iframe>`、关闭的 Shadow DOM 及 `HttpOnly` Cookie 受浏览器同源与安全策略限制，无法由页面脚本直接读取。
- 所有状态与 Token 缓存均仅保存在用户本地浏览器当前站点中，无任何第三方请求或运行时外部依赖。

## 测试与精简

使用 Node.js 与 Playwright 运行端到端浏览器测试（可使用系统已安装的 Edge 或 Chromium）：

```sh
npm install --no-save --no-package-lock playwright
VEDIOFASTER_BROWSER_CHANNEL=msedge node tests/browser.mjs
```

测试会验证：
- 完整版与精简版（移除 `BEGIN OPTIONAL`..`END OPTIONAL` 块）的核心连播与同源跨页续播
- 多候选下一集按钮保留手动选择、Shadow DOM、同源 `<iframe>`
- 通用多菜单目录（必修课 → 选修课 → 拓展课）自动切换直至全部学完
- 卡片布局 + 百分比进度 + 链接式并列菜单
- 播放期间后台定时保活刷新
- 超时跳转登录页后通过浏览器缓存 Token 自动恢复并续播

当前脚本版本为 `@version 0.1.0`，订阅地址指向 `main` 分支，Tampermonkey 会自动检测到新版本更新。
