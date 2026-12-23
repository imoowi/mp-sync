import { getCookie } from '../lib/http.js';
import { fillInTab } from '../lib/fill.js';
import { articleCoverSource } from '../lib/images.js';

// 抖音：没有可用的发布接口，打开创作者中心编辑器自动填充。
// - 正文有 ≥2 张图片：走「图文」（先上传图片，标题/描述框才会出现）
// - 没有配图：走「文章」形式（标题 + 正文，不强制配图）
// 两种形式都只填入内容并上传图片/封面，停留在当前编辑页，由用户确认后手动发布。
// 文章编辑器不在发布页的 default-tab 里：default-tab=4 现在是「发布全景视频」，
// 文章要先从发布页点「我要发文」，对应下面这个独立路由。
const ARTICLE_EDITOR = 'https://creator.douyin.com/creator-micro/content/post/article'
  + '?default-tab=4&enter_from=publish_page&media_type=article&type=new';
const IMAGE_EDITOR = 'https://creator.douyin.com/creator-micro/content/upload?default-tab=3';

export default {
  id: 'douyin',
  name: '抖音图文',
  home: 'https://creator.douyin.com/',

  async checkLogin() {
    // 创作者中心的登录会话是 sessionid / sid_guard Cookie
    for (const name of ['sessionid', 'sid_guard']) {
      if (await getCookie('https://creator.douyin.com', name)) return { name: '已登录' };
    }
    return null;
  },

  async publish(article) {
    const imgs = article.images?.length || 0;
    const notes = [];
    let title = article.title;
    // 抖音文章标题上限 30 字；图文标题上限更宽，保留原来的 55 字截断
    const titleLimit = imgs < 2 ? 30 : 55;
    if (title.length > titleLimit) {
      title = title.slice(0, titleLimit);
      notes.push(`标题超过 ${titleLimit} 字，已截断`);
    }
    const layout = 'input[placeholder*="标题"], textarea[placeholder*="标题"]';
    const editor = '.ProseMirror, [contenteditable="true"], textarea[placeholder*="描述"], textarea[placeholder*="文案"], textarea[placeholder*="正文"]';
    const appendNotes = (note, result) => [note, ...notes, result.note].filter(Boolean).join('；');

    // 图文要求 2–35 张图片：没有配图时改用「文章」形式
    if (imgs < 2) {
      notes.unshift('正文图片不足 2 张，已改用抖音「文章」形式（不强制配图）');
      const coverSrc = articleCoverSource(article);
      const base = {
        url: ARTICLE_EDITOR,
        loginRe: /login|passport/,
        titleSel: layout,
        bodySel: editor,
        filledOnly: true,
        ...(coverSrc ? {
          // 点击入口会动态创建 file input；截获后写入封面，并确认抖音的「编辑封面」弹窗。
          coverClickRe: [/^点击上传封面图$/],
          coverCaptureClick: true,
        } : {}),
      };
      // 只填写内容和上传封面，不点击存草稿或发布。
      return fillInTab(this.name, { ...article, title }, base).then((r) => {
        const coverApplied = /已选中封面|已保留编辑器中的封面/.test(r.note || '');
        const coverFailed = /封面未能|原文无封面|封面下载失败/.test(r.note || '');
        const note = !coverSrc
          ? '已填入抖音文章（标题 + 正文）；原文没有可用封面，请在当前页设置封面后自行发布'
          : coverApplied
          ? '已填入抖音文章（标题 + 正文）并上传封面，已保留在当前发布页；请确认后点击发布'
          : coverFailed
          ? '已填入抖音文章（标题 + 正文），封面未能自动上传，已保留在当前发布页；请手动设置封面后点击发布'
          : '已填入抖音文章（标题 + 正文），封面尚未确认，已保留在当前发布页；请检查封面后点击发布';
        return {
          ...r,
          filledOnly: true,
          note: appendNotes(note, r),
        };
      });
    }

    return fillInTab(this.name, { ...article, title }, {
      // default-tab=3 是「发布图文」
      url: IMAGE_EDITOR,
      loginRe: /login|passport/,
      // 图文要求 2–35 张图片，先上传正文图片，标题/描述输入框才会出现
      attachImages: 9,
      titleSel: layout,
      bodySel: editor,
      filledOnly: true,
    }).then((r) => ({
      ...r,
      filledOnly: true,
      note: appendNotes(
        /图片未能自动上传/.test(r.note || '')
          ? `已填入抖音图文（图片 ${imgs} 张），正文图片未能自动上传，已保留在当前发布页；请手动添加图片后点击发布`
          : `已填入抖音图文并上传图片（${imgs} 张），已保留在当前发布页；请确认后点击发布`,
        r,
      ),
    }));
  },
};
