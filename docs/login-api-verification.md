# 无页面登录检测接口

验证日期：2026-12-09。目标是用浏览器现有 Cookie 在扩展后台完成登录判断，不打开平台页面。

接口均为平台网页自用的非公开接口，可能随平台改版失效。只有返回明确用户信息、服务端登录状态或编辑器跳转时才判定为已登录；网络异常统一显示“登录状态待确认”，不直接判定为未登录。

| 平台 | 检测入口 | 已登录信号 | 明确未登录信号 |
| --- | --- | --- | --- |
| 博客园 | `GET https://i.cnblogs.com/api/settings` | `blogSite` 包含 `application`、`loginName` 或 `author` | HTTP 401 / `{"errors":["Unauthorized"]}` |
| 阿里云开发者社区 | `GET https://developer.aliyun.com/developer/api/my/user/getUser` | `success=true` 且返回 `aliyunPK` | `code=40001` |
| 华为云开发者社区 | `GET https://devdata.huaweicloud.com/rest/developer/fwdu/rest/developer/user/hdcommunityservice/v1/member/get-personal-info` | 返回个人资料对象 | HTTP 403 / `HD.92010003 token not found` |
| InfoQ 写作平台 | `GET https://account.infoq.cn/account/user` | `code=0` 且包含 `data.uid` | 登录页或错误响应 |
| 微博头条文章 | `GET https://card.weibo.com/article/v5/editor` | HTML 中 `window.__WB_GET_CONFIG` 包含有效 `uid` 和 `nick` | HTML 中没有有效 `uid` |
| 知识星球 | `GET https://api.zsxq.com/v2/users/self` | `succeeded=true` 且包含 `resp_data.user.user_id` | HTTP 401 |
| 网易号 | `GET https://mp.163.com/wemedia/navinfo.do` | `code=1` 且包含 `data.wemediaId` | `code=100021` / `100037` |
| 大鱼号 | `GET https://mp.dayu.com/`，读取服务端注入的 `globalConfig` | `isLogin=true` 且 `wmid` 非空 | `isLogin=false` 或 `wmid` 为空 |
| 企鹅号 | `GET https://om.qq.com/main/creation/article`，检查最终跳转地址 | 最终仍为 `/main/creation/article` | 跳转到 `/userAuth/index` |
| 一点号 | `GET https://mp.yidianzixun.com/api/refact-get-main-data2` | `code=0` 且返回统计对象 | HTTP 401 / 非零状态 |
| 语雀 | `GET https://www.yuque.com/api/mine` | `data.login` 非空 | HTTP 401 / 403 |
| Hashnode | `GET https://hashnode.com/api/publications` | `success=true`，博客记录含 `author`、`username` 和 `userRole` | HTTP 401 |
| Notion | `POST https://app.notion.com/api/v3/getSpaces`，JSON 请求体为 `{}` | `notion_user` 含有效 `id` 和 `name` | HTTP 401 |
| Medium | 先请求 `GET https://medium.com/me`，检查最终跳转地址 | 页面上下文跳转到 `/@用户名` | 明确跳转到 `/m/signin` 或 `/login` |

InfoQ 的账号接口会检查来源页，因此后台请求通过扩展的请求头规则将 `Origin`、`Referer` 调整为 `https://xie.infoq.cn`。
Hashnode 和 Notion 的后台请求也使用请求头规则补齐平台自身的 `Origin`、`Referer`。

美篇、即刻等把登录凭证放在站点 `localStorage` 的平台仍需要页面上下文读取，不能仅靠扩展后台请求完成。
Medium 会对扩展后台请求进入 Cloudflare 安全验证并返回 403；该响应只显示“登录状态待确认”，不据此判定未登录。
若已有 Medium 标签页，扩展只读该页面的登录标记作为后备，不会为了检测新建页面。
