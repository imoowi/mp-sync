import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { fill } from '../adapters/xiaohongshu.js';

test('小红书新版长文入口显示“开始写作”时仍能进入编辑器并暂存', async () => {
  let editorStarted = false;
  let saved = false;
  const actions = [];

  class TextArea {
    constructor(value = '') { this._value = value; this.offsetParent = {}; }
    get value() { return this._value; }
    set value(value) { this._value = value; }
    focus() {}
    dispatchEvent() {}
  }

  class Editor {
    constructor() {
      this.offsetParent = {};
      this.innerText = '';
    }
    focus() {}
    dispatchEvent(event) {
      if (event.type === 'paste') this.innerText = event.clipboardData.getData('text/plain');
    }
  }

  const title = new TextArea();
  const editor = new Editor();
  const button = (text, onClick) => ({
    textContent: text,
    offsetParent: {},
    children: [],
    closest: () => ({ click: onClick }),
  });
  const write = button('写长文', () => actions.push('写长文'));
  const start = button('开始写作', () => {
    editorStarted = true;
    actions.push('开始写作');
  });
  const save = button('暂存离开', () => {
    saved = true;
    actions.push('暂存离开');
  });

  const document = {
    querySelectorAll(selector) {
      if (selector === 'button,div,span,a') return [write, start, save];
      return [];
    },
    querySelector(selector) {
      if (selector.includes('标题')) return editorStarted ? title : null;
      if (selector.includes('ProseMirror')) return editorStarted ? editor : null;
      return null;
    },
    execCommand() {},
  };

  const result = await runInNewContext(`(${fill.toString()})(title,html)`, {
    title: '小红书长文测试',
    html: '<p>这是完整的小红书正文内容</p>',
    document,
    Event: class { constructor(type) { this.type = type; } },
    ClipboardEvent: class {
      constructor(type, init) { this.type = type; this.clipboardData = init.clipboardData; }
    },
    DataTransfer: class {
      constructor() { this.data = {}; }
      setData(type, value) { this.data[type] = value; }
      getData(type) { return this.data[type] || ''; }
    },
    DOMParser: class {
      parseFromString() { return { body: { innerText: '这是完整的小红书正文内容' } }; }
    },
    setTimeout(fn) { fn(); },
  });

  assert.equal(result.saved, true, result.steps.join('；'));
  assert.deepEqual(actions, ['写长文', '开始写作', '暂存离开']);
  assert.equal(title.value, '小红书长文测试');
  assert.match(result.steps.join('；'), /已填正文/);
  assert.equal(saved, true);
});
