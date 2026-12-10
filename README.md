# VedioFaster

网页视频连播的 Tampermonkey 脚本。打开第一集后，脚本等待浏览器报告播放结束，再使用网页自身提供的下一集入口。

[安装或订阅 Tampermonkey 脚本](https://raw.githubusercontent.com/Simple53/VedioFaster/main/vediofaster.user.js) · [查看 GitHub Releases](https://github.com/Simple53/VedioFaster/releases)

## 使用

1. 安装 [Tampermonkey](https://www.tampermonkey.net/)，打开上面的脚本链接并确认安装。
2. 打开视频页面，点击右下角的「开始连播」。如果浏览器要求播放手势，点击网页播放器的播放按钮。
3. 当前视频结束后，脚本寻找唯一可用的「下一集」「下一节」「Next video」等入口，或页面声明的 `rel="next"` 链接。出现多个候选时，由你选择下一集。
4. 点击「停止连播」关闭自动切换。开关仅记在当前标签页的当前站点。同站页面跳转后会保留开关状态。

## 教育部教育考试院培训平台

在登录页或已登录的学员首页点击「开始连播」。登录由你完成。若首页只有一个进行中的培训，脚本会沿平台按钮进入培训详情、课程目录和待学习课程。若有多个培训，请先选择项目。

视频自然结束后，脚本等待平台保存进度并返回目录，再打开待学习课程。若目录仍显示同一节未完成，脚本会停下来等你刷新。学习进度以平台记录为准。

保留课程标签页即可切到其他标签页。背景切换导致暂停时，脚本会尝试恢复一次。若浏览器限制有声自动播放，播放器可能静音启动。关闭课程标签页、关闭浏览器或系统休眠会中断播放。

已在登录后的真实 Edge 会话中验证从学员首页进入播放器，以及课程在后台自然结束后打开下一节并开始播放。

## 兼容范围

- 支持具有可访问 HTML5 `<video>` 的页面，包括更换片源的单页应用、同源 iframe 和开放的 Shadow DOM。
- 跨源 iframe 和关闭的 Shadow DOM 内部无法由顶层脚本读取。仅有图标且没有可识别文字或无障碍名称的下一集按钮需要手动操作。
- 支持正常播放和续播。浏览器自动播放限制、系统休眠和站点自身的播放规则仍然生效。课程记录由培训平台生成。
- 脚本在浏览器本地运行，启动前不会调用播放器或点击网页导航。只在检测到播放器或打开支持的培训平台入口时显示控件。

面板采用 HeroUI v3 的语义色板和焦点样式，使用原生按钮与 SVG 图标。窄屏和深色主题由面板自身样式处理，无运行时依赖。视觉规范参考 [unslop by Damir Sokolovsky](https://heydamir.design/unslop)。

## 测试与精简

使用 Node.js 和 Chromium 运行浏览器测试。

```sh
npm install --no-save --no-package-lock playwright
npx playwright install chromium
node tests/browser.mjs
```

测试会从内存副本删除 `BEGIN OPTIONAL` 和 `END OPTIONAL` 之间的整块，再分别运行完整和精简脚本。精简后使用原生按钮，保留直接嵌入页的视频播放、自然结束后切换以及同源页面跳转后的续播。测试还会检查完整脚本的动态播放器发现、iframe、Shadow DOM 和多候选处理。

订阅地址指向 `main` 分支。GitHub Release 仍为 `v0.0.1`，此次脚本的 `@version` 为 `0.0.1.3`，使 Tampermonkey 能识别对早期安装的更新。
