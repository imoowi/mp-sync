// 需要令牌的平台配置，保存在 chrome.storage.local 的 platformConfig 下
export const CONFIG_FIELDS = {
  devto: { name: 'dev.to', fields: [['apiKey', 'API Key（设置 > Extensions）', 'password']] },
  hashnode: { name: 'Hashnode', fields: [['publicationId', 'Publication ID（博客 ID，24位，网页同步无需 Token）', 'text']] },
  notion: { name: 'Notion', fields: [] },
  yuque: { name: '语雀', fields: [['repo', '目标知识库路径 user/repo（唯一知识库可自动识别，网页同步无需 Token）', 'text']] },
};

export async function getConfig(id) {
  const all = (await chrome.storage.local.get('platformConfig')).platformConfig || {};
  return all[id] || {};
}

export class NotConfigured extends Error {
  constructor(platform) {
    super(`${platform} 尚未配置令牌，请在扩展「设置」页填写`);
    this.notLoggedIn = true;
    this.notConfigured = true;
  }
}
