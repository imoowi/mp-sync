(() => {
  if (window.__mpSyncStatusInstalled) return;
  window.__mpSyncStatusInstalled = true;

  const HOST_ID = 'mp-sync-page-status';

  function ensureHost() {
    let host = document.getElementById(HOST_ID);
    if (host) return host;
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'all:initial;position:fixed;top:16px;right:16px;z-index:2147483647;pointer-events:auto';
    host.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(host);
    return host;
  }

  function render(status = {}) {
    if (status.dismiss) {
      document.getElementById(HOST_ID)?.remove();
      return;
    }
    const host = ensureHost();
    const root = host.shadowRoot;
    const state = ['done', 'action', 'error'].includes(status.state) ? status.state : 'working';
    const platform = String(status.platform || '文章同步助手');
    const message = String(status.message || '正在准备同步…');
    const detail = String(status.detail || '');
    const value = Math.max(0, Math.min(100, Number(status.progress) || 0));
    const stateText = state === 'done' ? '已完成'
      : state === 'action' ? '等待你操作'
        : state === 'error' ? '未完成' : `进行中 ${value}%`;

    root.innerHTML = `
      <style>
        :host { color-scheme: light; }
        * { box-sizing: border-box; }
        .card {
          width: 330px; max-width: calc(100vw - 32px); overflow: hidden;
          border: 1px solid #d6dbe2; border-radius: 8px; background: #fff;
          box-shadow: 0 10px 28px rgba(20, 31, 48, .18);
          color: #192230; font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        }
        .top { display: flex; align-items: center; gap: 9px; padding: 12px 12px 9px; }
        .mark { position: relative; flex: 0 0 18px; width: 18px; height: 18px; border-radius: 50%; background: #e9f7ef; color: #0b7a43; }
        .working .mark { border: 2px solid #b9ddca; border-top-color: #0b7a43; background: transparent; animation: spin .8s linear infinite; }
        .done .mark::after, .action .mark::after { content: "✓"; position: absolute; inset: 0; display: grid; place-items: center; font-size: 12px; font-weight: 800; }
        .action .mark { background: #fff4d6; color: #8a5a00; }
        .error .mark { background: #fff0f0; color: #b42318; }
        .error .mark::after { content: "!"; position: absolute; inset: 0; display: grid; place-items: center; font-size: 12px; font-weight: 800; }
        .title { min-width: 0; flex: 1; }
        .name { overflow: hidden; color: #5c6777; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
        .state { margin-top: 1px; color: #192230; font-size: 12px; font-weight: 700; }
        .close { width: 24px; height: 24px; border: 0; border-radius: 4px; background: transparent; color: #667085; cursor: pointer; font: 18px/1 sans-serif; }
        .close:hover { background: #f2f4f7; color: #192230; }
        .body { padding: 0 12px 12px 39px; }
        .message { color: #253044; font-weight: 600; word-break: break-word; }
        .detail { margin-top: 4px; color: #667085; font-size: 12px; word-break: break-word; }
        .track { height: 4px; margin-top: 10px; overflow: hidden; border-radius: 2px; background: #edf0f3; }
        .bar { width: ${value}%; height: 100%; background: #18a058; transition: width .25s ease; }
        .action .bar { background: #d99b18; }
        .error .bar { background: #d92d20; }
        @keyframes spin { to { transform: rotate(360deg); } }
        @media (prefers-reduced-motion: reduce) { .working .mark { animation: none; } }
      </style>
      <div class="card ${state}" role="status" aria-live="polite">
        <div class="top">
          <span class="mark"></span>
          <div class="title"><div class="name">${escapeHtml(platform)} · 文章同步</div><div class="state">${escapeHtml(stateText)}</div></div>
          <button class="close" aria-label="关闭同步提示">×</button>
        </div>
        <div class="body">
          <div class="message">${escapeHtml(message)}</div>
          ${detail ? `<div class="detail">${escapeHtml(detail)}</div>` : ''}
          <div class="track"><div class="bar"></div></div>
        </div>
      </div>`;
    root.querySelector('.close')?.addEventListener('click', () => host.remove());
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]);
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'mpSyncStatus') render(message.status);
  });
})();
