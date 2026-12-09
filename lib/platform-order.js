// 常用平台优先：成功同步次数降序，次数相同按最近使用时间降序，从未使用时保留默认顺序。
export function orderPlatforms(platforms, usage = {}, savedOrder = []) {
  const index = new Map(platforms.map((p, i) => [p.id, i]));
  const stat = (id) => {
    const value = usage?.[id];
    return {
      count: Number.isFinite(value?.count) && value.count > 0 ? value.count : 0,
      lastUsedAt: Number.isFinite(value?.lastUsedAt) && value.lastUsedAt > 0 ? value.lastUsedAt : 0,
    };
  };
  const ordered = [...platforms].sort((a, b) => {
    const x = stat(a.id), y = stat(b.id);
    return y.count - x.count || y.lastUsedAt - x.lastUsedAt || index.get(a.id) - index.get(b.id);
  });
  if (!Array.isArray(savedOrder) || savedOrder.length === 0) return ordered;
  const byId = new Map(ordered.map((p) => [p.id, p]));
  const result = [];
  const used = new Set();
  for (const id of savedOrder) {
    const platform = byId.get(id);
    if (platform && !used.has(id)) {
      result.push(platform);
      used.add(id);
    }
  }
  for (const platform of ordered) {
    if (!used.has(platform.id)) result.push(platform);
  }
  return result;
}

export function bumpUsage(usage = {}, id, now = Date.now()) {
  const old = usage?.[id] || {};
  return {
    ...usage,
    [id]: {
      count: (Number.isFinite(old.count) && old.count > 0 ? old.count : 0) + 1,
      lastUsedAt: now,
    },
  };
}

export function movePlatformRelative(platforms, id, targetId, before) {
  if (id === targetId) return platforms;
  const item = platforms.find((p) => p.id === id);
  if (!item) return platforms;
  const result = platforms.filter((p) => p.id !== id);
  const target = result.findIndex((p) => p.id === targetId);
  if (target < 0) return platforms;
  result.splice(target + (before ? 0 : 1), 0, item);
  return result;
}

export function usageFromDrafts(entries = {}) {
  const usage = {};
  for (const [key, value] of Object.entries(entries)) {
    if (!key.startsWith('draft:') || !value?.synced) continue;
    for (const [id, result] of Object.entries(value.synced)) {
      const old = usage[id] || { count: 0, lastUsedAt: 0 };
      usage[id] = {
        count: old.count + 1,
        lastUsedAt: Math.max(old.lastUsedAt, Number(result?.time) || 0),
      };
    }
  }
  return usage;
}
