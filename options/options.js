import { CONFIG_FIELDS } from '../lib/config.js';

const form = document.querySelector('#form');
const all = (await chrome.storage.local.get('platformConfig')).platformConfig || {};
for (const [id, { name, fields }] of Object.entries(CONFIG_FIELDS)) {
  const fs = document.createElement('fieldset');
  fs.innerHTML = `<legend>${name}</legend>`;
  if (id === 'devto' || id === 'hashnode') {
    const link = document.createElement('a');
    link.href = id === 'devto' ? 'https://dev.to/settings/extensions' : 'https://hashnode.com/settings/developer';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = id === 'devto' ? 'dev.to API Key' : 'Hashnode Personal Access Token';
    fs.append(link);
  }
  for (const [key, label, type] of fields) {
    const l = document.createElement('label');
    l.append(label);
    const input = Object.assign(document.createElement('input'), { type, value: all[id]?.[key] || '' });
    input.dataset.id = id;
    input.dataset.key = key;
    l.append(input);
    fs.append(l);
  }
  form.append(fs);
}
document.querySelector('#save').addEventListener('click', async () => {
  const cfg = {};
  for (const i of form.querySelectorAll('input')) (cfg[i.dataset.id] ||= {})[i.dataset.key] = i.value.trim();
  await chrome.storage.local.set({ platformConfig: cfg });
  document.querySelector('#msg').textContent = '已保存';
});
