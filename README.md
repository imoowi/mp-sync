# 公众号文章同步助手

把微信公众号文章一键保存为其他内容平台的草稿，支持封面预览与 AI 生成、AI 辅助编辑、自动保存、图片转存和草稿链接回跳。

[![Test](https://github.com/imoowi/mp-sync/actions/workflows/test.yml/badge.svg)](https://github.com/imoowi/mp-sync/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/imoowi/mp-sync)](https://github.com/imoowi/mp-sync/releases/latest)

![公众号文章同步助手界面](pic/ScreenShot_2026-11-18_221755_274@2x.png)

这是一个开源的 Manifest V3 扩展，支持 Microsoft Edge、Google Chrome，并提供 Firefox 兼容构建。它没有开发者服务器，文章、编辑内容和同步记录只保存在浏览器本地；只有在你主动选择平台并点击“同步为草稿”后，数据才会发送到对应平台。

> 扩展只保存草稿，不会自动发布，也不会绕过平台登录、验证码或访问限制。

## 功能

- 从微信公众号文章页读取标题、作者、摘要、正文、图片和封面。
- 使用 Markdown 编辑器修改文章，按文章地址自动保存，可随时恢复原文。
- Markdown 预览支持 ```` ```mermaid ```` 代码块，使用本地打包的 Mermaid 渲染流程图、时序图等图表；语法错误会回退显示原始代码。渲染成功后会缓存为 PNG，同步时自动替换为图片 Markdown / HTML。
- Mermaid 图表只作为正文图片同步，不会在缺少封面时被当作封面；封面优先使用原文封面或用户通过 AI 生成并确认的封面。
- 编辑页展示文章封面缩略图，点击可查看大图；无封面或加载失败时显示占位。
- 编辑页可根据标题、摘要和正文生成新封面：DeepSeek 等文本模型负责设计标题、配色和版式，浏览器本地渲染成图；也支持需要 Images API 的图片模型。
- 编辑页提供 AI 助手，可润色、精简、扩写、纠错、续写、生成摘要和标题建议，也可输入自定义要求。
- 编辑页提供“请作者喝咖啡”入口，可扫码赞赏作者。
- 一次选择多个平台，将文章保存到各平台草稿箱。
- 对支持的平台直接调用草稿接口；其他平台打开编辑器并自动填充内容。
- 自动下载公众号图片并转存到目标平台图床，尽量解决图片防盗链问题。
- 记录草稿 ID 和链接，再次同步时可更新已创建的草稿。
- 每个平台使用独立适配器，平台改版时可按平台单独修复。

## 支持平台

| 同步方式 | 平台 |
| --- | --- |
| 接口直接保存草稿 | 微信公众号、掘金、CSDN、知乎、思否、开源中国、51CTO、简书、哔哩哔哩、搜狐号、雪球、人人都是产品经理 |
| 打开编辑器自动填充 | 小红书、今日头条、百家号、豆瓣、美篇、抖音图文（百家号、抖音只填写并上传图片，停留在当前页由用户手动发布） |
| 打开编辑器并重新加载校验（Edge 实测） | 微博头条文章、知识星球长文章、一点号：正文和单图封面均从服务器草稿重新打开核对 |
| 打开编辑器自动填充（新增，选择器未经逐一实测） | 博客园、腾讯云开发者社区、华为云开发者社区；阿里云开发者社区支持标题、Markdown 正文 |
| 暂时隐藏 | InfoQ 写作平台：从同步平台列表中隐藏，适配器和已有记录保留，便于以后恢复 |
| 草稿同步已实测 | 网易号：只填写标题和正文，填写完成后立即结束，由平台自行保存；不操作封面，不等待自动保存提示，不跳转草稿箱 |
| 平台权限受限 | 大鱼号：当前账号已登录，但写作页明确提示入驻资料审核中、写文章功能未开通；扩展明确拦截，不填写、不发布 |
| 自动填充、封面和草稿保存已实测 | 企鹅号：标题、正文和单图封面可自动写入；自动选择并确认“个人观点，仅供参考”；实际点击“存草稿”后即视为完成，不再要求从草稿箱找回 `articleId`。今日头条只填写标题和正文，完成后立即结束 |
| 网页草稿同步已实测 | Hashnode、Medium：填写完成后等待自动保存并保留当前编辑页；Notion 私人页面：填写完成后等待自动保存；语雀目标知识库：Markdown 原文写入并点击更新保存 |
| 官方 API，需在扩展「设置」页填令牌 | dev.to |
| 动态内容填充 | 即刻（需用户自行确认发送） |

同步平台会按成功同步次数自动排序：常用平台排在前面，次数相同时最近使用的优先；
没有使用记录的新平台保留默认位置。
同步面板的登录状态统一显示“已登录”，不再展示平台昵称或账号名。
每个同步打开的标签页右上角会显示悬浮进度卡，持续提示当前平台、正在执行的步骤和百分比；
完成、等待用户操作或失败时会切换为对应状态，用户可以关闭提示卡后直接在当前页面继续操作。

dev.to 草稿使用 [官方 Forem API](https://developers.forem.com/api/v1)：在
[dev.to 设置](https://dev.to/settings/extensions) 中获取 API Key，填写到扩展设置并保存。
登录状态会优先验证 API Key；没有配置 Key 时通过浏览器里的 dev.to 网页会话检测，显示“网页已登录”，但仍需配置 API Key 才能保存草稿。
浏览器登录不能替代 API Key。扩展验证令牌所属账号，以 Markdown 创建未发布草稿，
保存成功后不再做服务器二次回读，直接返回该草稿的 `/edit` 编辑页。再次同步仅更新仍属于
当前账号的未发布草稿；已发布或删除的旧稿不会被覆盖。dev.to 限制同一标题在五分钟内重复创建，
遇到该 422 时会优先返回标题和 Markdown 完全一致的未发布草稿；列表未提供正文时只安全返回
同标题草稿并提示检查内容，不覆盖该草稿，也不会继续重复创建。
图片仍为原文外链。2026-12-08 已在 Edge 实测 API Key 验证、草稿创建、同稿更新和重复标题恢复。

Hashnode 默认使用网页登录和原生 Markdown 编辑器，无需 Token 或 Pro。
在扩展设置填写目标博客的24位 Publication ID，可从博客控制台地址
`/dashboards/<Publication ID>/general` 获取。同步先核对目标博客，再新建空白草稿；
再次同步也新建草稿并保留原稿，不自动覆盖。写入标题和 Markdown 后等待自动保存，
保留当前 Hashnode 草稿编辑页并直接返回；不退出编辑器，不跳草稿箱，不重新打开核对。
不会点击发布或提交审核。
图片保留原文外链，图片上传和外链可用性未实测。官方 API 实现保留为独立模块导出，
不作为默认流程，也不会在网页失败时自动尝试 API。

Medium 使用网页登录和编辑器自动保存，不要求 API Token。每次同步打开新的空白文章，写入标题和正文后保留在当前编辑页，
等待自动保存即结束；不跳转草稿箱，不会点击 Publish，也不会覆盖原草稿。

Notion 使用网页登录，在私人区域新建页面并自动保存，不要求 Integration Token。扩展通过工作区外壳和可编辑正文识别登录状态，
确认页面属于私人区域，
写入标题和正文后等待自动保存，保存步骤完成即返回私人页面；Notion 长文会使用虚拟化块，因此不再做全篇 DOM 回读。
不会分享页面。2026-12-08 已在 Edge 实测创建和写入。Notion 没有独立的“草稿”状态，成功结果是私人存档页面。

语雀使用网页登录和文档自动保存，不要求 Personal Token。扩展从侧边栏识别知识库：只有一个知识库时可自动使用，
多个知识库时需在设置填写 `user/repo`，不会按默认排序猜测。同步时将编辑器里的 Markdown 原文直接写入新文档，
再点击“更新”进入阅读页，以更新完成作为成功条件，不做字符数或逐段 DOM 校验。不会点击分享或发布；
文档可见范围沿用知识库设置。

各平台接口均为非公开接口，可能随平台改版失效。扩展不会点击发布按钮；抖音、美篇等平台的具体草稿流程以编辑器当前界面为准。

抖音图文在正文图片达到 2 张时先上传正文图片，再填入标题和描述；图片不足 2 张时使用抖音「文章」形式并填入正文，原文有封面时继续上传封面。
抖音和百家号都不会点击“暂存离开”“存草稿”或发布按钮，只保留当前编辑页，由用户检查内容后自行点击发布。

微博头条文章使用新版 v5 编辑器，每次同步先新建草稿，避免覆盖已有文章。保存后重新加载核对标题和正文；正文图片暂时移除并提示手动上传，避免外链图片导致整篇保存失败。

阿里云开发者社区的“文章图片”可以在编辑页临时上传，但平台保存草稿时不会持久化该图片。扩展因此不启用自动封面，避免误报成功；请在草稿保存后手动上传封面。

知识星球使用长文章编辑器，不需要在同步面板长期保存地址。第一次同步前打开目标星球页面，扩展会从唯一目标自动识别并在成功后记住；之后无需保留星球页面。旧版本保存过的地址和成功记录仍可兼容恢复。完整文字内容保存到“我的文章”草稿箱，刷新后从服务器草稿列表恢复并核对。支持扩展内“打开草稿”回跳，不自动发布。外链图片暂时移除并提示手动上传。

## 安装

### 从 Release 安装

1. 打开 [最新 Release](https://github.com/imoowi/mp-sync/releases/latest)，下载 `gzh-sync-<version>.zip`。
2. 解压 ZIP 文件。
3. Edge 打开 `edge://extensions`，Chrome 打开 `chrome://extensions`。
4. 开启“开发人员模式”，点击“加载解压缩的扩展”，选择解压后的目录。
5. 在浏览器中分别登录需要同步的平台。扩展复用已有登录状态，不保存账号密码。

### 从源码安装

在浏览器扩展管理页选择“加载解压缩的扩展”，直接选择本仓库根目录即可。项目不需要安装依赖或执行构建。

### Firefox 测试版

运行 `npm run pack:firefox` 生成 `dist/firefox/` 和 `dist/gzh-sync-firefox-<version>.zip`。Firefox 打开 `about:debugging#/runtime/this-firefox`，点击“临时加载附加组件”，选择 `dist/firefox/manifest.json`。临时扩展在 Firefox 重启后失效；正式安装需要提交 AMO 审核并签名。

## 使用

1. 打开任意 `https://mp.weixin.qq.com/s/...` 文章。
2. 点击页面右侧的“编辑文章”，或点击扩展图标后选择“去同步”。
3. 在 Markdown 编辑页修改标题、摘要和正文。
4. 点击“同步到平台”，勾选目标平台。
5. 点击“同步为草稿”，完成后打开草稿链接检查内容并自行发布。

编辑内容按文章地址保存在本地，下次打开同一篇文章仍会保留。编辑页中的“恢复原文”可以放弃修改。

### 配置 AI 助手

1. 打开扩展设置页的“AI 助手”区域。
2. 选择 DeepSeek、OpenAI、Ollama 预设，或自行填写 OpenAI 兼容服务地址。
3. 填写模型 ID 和 API Key。Chat Completions 适用于多数兼容服务；OpenAI 官方接口可选择 Responses API。
4. 保存或测试连接时，只授权该 AI 服务域名。API Key 默认仅保存在本次浏览器会话，勾选“记住”后才写入本地存储。
5. 回到编辑页点击“AI 助手”。有选区时处理选中内容，没有选区时处理当前正文；摘要和标题建议使用全文。

AI 结果始终先显示在结果框中，由用户确认后再替换选区、替换正文、填入摘要或采用标题，不会自动覆盖内容。扩展不会把 API Key 或文章内容发送给开发者。

“AI 助手”和“AI 处理封面”弹窗右上角都提供常驻“⚙ 设置”入口，可直接打开设置页切换模型。修改并保存后返回编辑器，状态栏会自动显示新的服务地址和模型。

如需生成封面，在同一设置区域选择封面生成方式：

- 默认“文本模型设计 + 本地排版”：适合 DeepSeek 等文本模型，不需要图片生成接口。模型返回标题、副标题、配色和风格 JSON，扩展在浏览器 Canvas 中绘制封面。
- “图片生成 API”：适合支持 Images API 的模型，例如 gpt-image。需要填写图片模型；图片服务地址和 API Key 可以复用上方配置，也可以单独填写。

回到编辑页点击封面下方的“✨ AI 处理封面”，生成并确认后即可设为当前草稿封面。生成的封面会保存到本地草稿，并在同步时按普通封面图片上传到目标平台。

## 开发

要求 Node.js 22 或更高版本，无需安装 npm 依赖。

```bash
git clone https://github.com/imoowi/mp-sync.git
cd mp-sync
npm test
```

常用命令：

```bash
npm test          # 运行全部测试
npm run pack      # 自检并生成 dist/gzh-sync-<version>.zip
npm run pack:firefox  # 自检并生成 Firefox 目录与 dist/gzh-sync-firefox-<version>.zip
npm run icons     # 重新生成插件图标
```

发布前请确认 `manifest.json`、`package.json`、`docs/review-notes.md` 和隐私政策中的版本信息一致。

## 项目结构

```text
manifest.json          # 扩展清单与权限
background.js          # 调度各平台适配器
content/wechat.js      # 抓取公众号文章
content/panel.js       # 文章页右侧面板
adapters/*.js          # 各平台 checkLogin / publish 适配器
lib/html2md.js         # HTML -> Markdown
lib/ai.js              # AI 配置、提示词和接口请求
lib/cover-ai.js        # AI 封面提示词与 Images API 请求
lib/http.js            # 请求与 Cookie 工具
lib/fill.js            # 页面编辑器自动填充
popup/                 # 编辑页和弹窗界面
popup/ai.js            # 编辑页 AI 助手交互
popup/cover-ai.js      # 编辑页 AI 封面生成与应用
icons/                 # 扩展图标
scripts/               # 图标生成与商店打包脚本
tests/                 # Node.js 测试
docs/                  # 隐私政策、权限说明和商店审核材料
```

## 隐私与安全

- 扩展没有开发者运营的数据服务器，不包含广告、统计 SDK 或远程代码。
- 文章和编辑内容保存在 `chrome.storage.local`。
- AI 功能使用用户自己的 API Key，直接访问用户配置的服务地址；API Key 默认只保存在 `chrome.storage.session`。
- AI 生成的封面会压缩后保存到当前文章草稿的本地存储中；未确认应用的预览不会写入草稿。
- Cookie 和部分平台的网页 `localStorage` 只用于判断登录状态及完成平台请求校验，不导出到开发者。
- 完整的数据处理说明见 [隐私政策](docs/privacy.html)，权限用途见 [docs/permissions.md](docs/permissions.md)。
- 安全问题请不要公开提交 Issue，按 [SECURITY.md](SECURITY.md) 私下报告。

## 已知限制

- 平台接口并非官方公开 API，改版后可能需要更新适配器。
- 部分平台要求中国大陆网络、手机号或扫码登录。
- 页面自动填充依赖目标平台的 DOM，平台前端更新后可能失效。
- 微信图片有防盗链，个别图片或平台仍可能需要手动重新上传。
- AI 输出质量取决于用户选择的模型和服务商；不同兼容接口可能对参数或响应格式存在细微差异。
- “图片生成 API”模式需要支持图片生成的模型；DeepSeek 等纯文本模型请使用默认的“文本模型设计 + 本地排版”模式。
- Mermaid 同步依赖浏览器成功渲染并缓存 PNG；语法错误或尚未完成渲染的图表会保留代码块。支持图床转存的平台会自动上传图表图片，不支持正文图片上传的平台可能仍需手动处理。
- 扩展只负责创建草稿，不代替用户检查版权、平台规则或最终发布内容。

## 参与贡献

欢迎提交 Bug、平台适配和新功能。开始前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。

提交 Pull Request 前至少运行：

```bash
npm test
npm run pack
```

## License

本项目使用 [MIT License](LICENSE)。

第三方组件：Mermaid 13.0.0，按 MIT License 本地打包；许可证和第三方声明见 `popup/vendor/`。

本项目不是腾讯、微信、Microsoft、Google 或任何受支持平台的官方产品，也未获得其背书或授权。文中出现的平台名称和商标归各自权利人所有。

---

English: WeChat Article Draft Sync is an open-source Chromium extension that saves WeChat Official Account articles as drafts on multiple Chinese content platforms. It edits content locally, never publishes automatically, and does not operate a developer server.
