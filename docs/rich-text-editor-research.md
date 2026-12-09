# 富文本编辑器调研与移植建议

说明：本报告基于对主流编辑器的已有了解整理，未联网核对最新 star 数与版本，选型落地前请再确认一次许可证和体积。

## 1. 当前编辑器现状

- 形态：左侧 Markdown 源码 textarea，右侧只读预览（`popup/editor.js`、`lib/md2html.js`）。
- 数据流：公众号 HTML 经 `html2md` 转为 Markdown，保存为 `draft.edited.markdown`，各平台适配器再用 `md2html` 或直接使用 Markdown。
- 约束：Chrome 扩展 MV3，页面 CSP 禁止远程脚本，所有依赖必须本地打包；项目零依赖、无构建步骤。
- 痛点：用户看到的是 Markdown 符号，不是最终效果；不能直接粘贴带格式内容；没有图片、表格的可视化操作。

## 2. 主流编辑器对比

| 编辑器 | 内核 | 许可 | 特点 | 适合本项目程度 |
|---|---|---|---|---|
| Tiptap | ProseMirror 封装 | MIT（核心），部分云功能收费 | 无头（headless）、扩展丰富、有官方 Markdown 扩展、Vue/React/原生均可 | 最高 |
| ProseMirror | 自研文档模型 | MIT | 最灵活，Tiptap、Milkdown 等都基于它，但要自己搭 UI | 高，但成本大 |
| Milkdown | ProseMirror + remark | MIT | 所见即所得 Markdown，Markdown 为一等公民，插件化 | 高 |
| Lexical | Meta 自研 | MIT | 性能好、体积小，Markdown 转换由插件提供，生态较新 | 中 |
| Quill | 自研 Delta | BSD | 上手简单、外观成熟，但 Delta 模型与 Markdown 对应差，表格弱 | 低 |
| CKEditor 5 | 自研 | GPL / 商业 | 功能最全、协作强，授权复杂、体积大 | 低 |
| TinyMCE | 传统 contenteditable | GPL / 商业 | 传统 Word 式，企业常用，体积大 | 低 |
| Wangeditor | 自研 | MIT | 中文社区，开箱即用，面向国内 CMS | 中低（Markdown 互转弱） |
| Vditor | 自研 | MIT | 同时提供所见即所得、即时渲染、分屏三种模式，中文友好，Markdown 为核心 | 高 |
| Typora / Notion 风格 | 产品而非库 | - | 即时渲染、斜杠菜单、块拖拽 | 作为交互参考 |

## 3. 推荐

首选 Tiptap（含 `@tiptap/markdown` 扩展）：

1. 数据仍然是 Markdown，现有同步链路、适配器、导入导出 .md 都不用改。
2. 同类编辑器中扩展最全：表格、任务列表、图片、代码块高亮、占位符、字数统计等都有现成扩展。
3. 无头设计，工具栏可沿用现有样式，不被预置 UI 绑定。
4. MIT，可在 MV3 中本地打包。

备选：Vditor。它自带三种模式和完整工具栏，集成最快，但样式较重，改造自由度低于 Tiptap。如果只想以最少改动上线，选它。

代价：需要引入打包步骤（esbuild 即可），输出到 `popup/vendor/`，扩展包体积增加约 200-400 KB。当前项目没有构建环节，这是最大的工程变化。

## 4. 值得抄的作业

按价值排序：

1. 所见即所得与源码模式一键切换：Vditor、Typora 的做法。保留现有 textarea 作为「源码」模式，新增「富文本」模式，两者共享同一份 Markdown。风险最低。
2. 粘贴处理：Tiptap、Notion 都能把网页粘贴的 HTML 清洗成结构化内容。对本项目价值很大，公众号内容粘贴最常见。可复用已有 `html2md`。
3. 气泡工具栏（选中文字后浮出）：Medium、Notion、Tiptap BubbleMenu。比顶部固定工具栏更省操作。
4. 斜杠命令 `/`：Notion、Tiptap Suggestion。输入 `/` 选择标题、列表、代码块、图片。
5. 图片的拖拽、粘贴上传与预览：Typora、语雀。配合现有 `lib/images.js` 的图片转存能力。
6. 表格可视化编辑：Tiptap Table、Milkdown。公众号文章表格很常见，纯 Markdown 编辑最痛苦。
7. Markdown 输入规则：输入 `## `、`- `、`**x**` 自动变格式（Tiptap InputRules）。老用户的习惯不会被破坏。
8. 大纲与字数统计：Typora 的大纲侧栏、CharacterCount 扩展。
9. 撤销重做、历史记录：ProseMirror 内置，比现在 `execCommand` 的做法稳。

暂不建议：协同编辑、评论批注（CKEditor 的强项）、拖拽排序块、AI 补全。对同步工具价值低，成本高。

## 5. 实施路线

阶段 1（约 1 天）：
- 引入 esbuild，打包 Tiptap + StarterKit + Markdown + Table + Image + Link + Placeholder 到 `popup/vendor/`。
- 编辑器增加「富文本 / 源码」切换，两种模式互相转换 Markdown，沿用自动保存。

阶段 2：
- 粘贴清洗、气泡工具栏、斜杠菜单、图片粘贴。

阶段 3：
- 表格工具、大纲、字数统计。

## 6. 风险与验证点

- Markdown 往返保真：富文本转回 Markdown 时，嵌套列表、表格、HTML 块可能被改写。需用现有 `tests/` 增加往返用例，并以公众号真实文章样本验证。
- 各平台适配器依赖当前 Markdown 格式，切换模式不得改变输出风格。
- 公众号特有内容（视频、小程序卡片、公式）无对应节点，需要定义为原样保留的节点，否则会丢失。
- CSP：打包产物必须本地加载，不使用内联脚本。
- 项目 README 强调零依赖，引入构建链需要同步更新 `scripts/pack.mjs` 和 CONTRIBUTING。

## 7. 结论

选 Tiptap，保留 Markdown 作为唯一存储格式，源码模式不删。先做「模式切换 + 粘贴清洗」，这是用户感知最强、风险最小的组合。
