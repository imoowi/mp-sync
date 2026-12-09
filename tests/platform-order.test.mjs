import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bumpUsage, movePlatformRelative, orderPlatforms, usageFromDrafts } from '../lib/platform-order.js';

const platforms = [
  { id: 'a', name: 'A' },
  { id: 'b', name: 'B' },
  { id: 'c', name: 'C' },
  { id: 'd', name: 'D' },
];

test('平台排序：使用次数优先，其次最近使用，最后保留默认顺序', () => {
  const ordered = orderPlatforms(platforms, {
    a: { count: 2, lastUsedAt: 100 },
    b: { count: 5, lastUsedAt: 50 },
    c: { count: 2, lastUsedAt: 300 },
  });
  assert.deepEqual(ordered.map((p) => p.id), ['b', 'c', 'a', 'd']);
});

test('平台排序：无记录、非法记录和空列表均安全', () => {
  assert.deepEqual(orderPlatforms(platforms, {}).map((p) => p.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(orderPlatforms(platforms, {
    a: { count: -1 }, b: { count: '5', lastUsedAt: NaN },
  }).map((p) => p.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(orderPlatforms([], {}), []);
});

test('自定义拖动顺序优先，未知和重复 ID 被忽略，新平台追加到末尾', () => {
  assert.deepEqual(orderPlatforms(platforms, {}, ['c', 'missing', 'c', 'a']).map((p) => p.id), ['c', 'a', 'b', 'd']);
});

test('拖动排序：可插到目标前后，ID 相同时保持原顺序', () => {
  const ids = (value) => value.map((p) => p.id);
  assert.deepEqual(ids(movePlatformRelative(platforms, 'd', 'a', true)), ['d', 'a', 'b', 'c']);
  assert.deepEqual(ids(movePlatformRelative(platforms, 'a', 'c', false)), ['b', 'c', 'a', 'd']);
  assert.equal(movePlatformRelative(platforms, 'a', 'a', true), platforms);
  assert.equal(movePlatformRelative(platforms, 'missing', 'a', true), platforms);
});

test('记录同步次数和最近时间，不改动其他平台', () => {
  const old = { a: { count: 2, lastUsedAt: 10 }, b: { count: 1, lastUsedAt: 20 } };
  assert.deepEqual(bumpUsage(old, 'a', 99), {
    a: { count: 3, lastUsedAt: 99 },
    b: { count: 1, lastUsedAt: 20 },
  });
  assert.deepEqual(old.a, { count: 2, lastUsedAt: 10 });
});

test('从已有草稿同步记录恢复使用频率', () => {
  const usage = usageFromDrafts({
    'draft:one': { synced: { a: { time: 100 }, b: { time: 200 } } },
    'draft:two': { synced: { a: { time: 300 } } },
    'draft:empty': {},
    other: { synced: { a: { time: 999 } } },
  });
  assert.deepEqual(usage, {
    a: { count: 2, lastUsedAt: 300 },
    b: { count: 1, lastUsedAt: 200 },
  });
});
