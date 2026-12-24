// 生成 Firefox 专用的解压目录和 AMO 上传 zip：
//   npm run pack:firefox
// Firefox 使用 browser.* Promise API 和 background.scripts；构建时只在输出副本中转换，不改动源文件。
import {
  readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync,
  rmSync, cpSync,
} from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const INCLUDE = ['background.js', 'adapters', 'content', 'lib', 'popup', 'options', 'icons'];

function walk(dir, prefix = '') {
  const full = join(dir, prefix);
  if (!existsSync(full)) throw new Error('缺少 ' + prefix);
  if (statSync(full).isFile()) return [prefix];
  return readdirSync(full)
    .filter((name) => !name.startsWith('.'))
    .flatMap((name) => walk(dir, prefix ? join(prefix, name) : name));
}

export function firefoxManifest(base) {
  const manifest = structuredClone(base);
  manifest.background = { scripts: ['background.js'], type: 'module' };
  manifest.browser_specific_settings = {
    gecko: {
      id: 'gzh-sync@imoowi.github.io',
      strict_min_version: '142.0',
      data_collection_permissions: {
        required: ['authenticationInfo', 'websiteContent'],
      },
    },
  };
  return manifest;
}

export function transformForFirefox(source) {
  return source
    .replace(/globalThis\.chrome\b/g, 'globalThis.browser')
    .replace(/(?<![\w$])chrome\./g, 'browser.');
}

export function buildFirefox({ outDir = join(root, 'dist', 'firefox') } = {}) {
  const base = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  const manifest = firefoxManifest(base);
  const files = INCLUDE.flatMap((entry) => {
    const full = join(root, entry);
    if (!existsSync(full)) throw new Error('缺少 ' + entry);
    if (statSync(full).isFile()) return [entry];
    return walk(root, entry).map((p) => p.split(sep).join('/'));
  }).sort();

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const file of files) {
    const src = join(root, file);
    const dest = join(outDir, file);
    mkdirSync(dirname(dest), { recursive: true });
    if (file.endsWith('.js') && !file.startsWith('popup/vendor/')) {
      writeFileSync(dest, transformForFirefox(readFileSync(src, 'utf8')));
    } else {
      cpSync(src, dest);
    }
  }
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { outDir, manifest, files: ['manifest.json', ...files].sort() };
}

// 纯 Node zip（deflate + 标准中央目录），便于直接上传 AMO。
function makeZip(outDir, files) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const d = new Date();
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();

  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const data = readFileSync(join(outDir, f));
    const comp = deflateRawSync(data, { level: 9 });
    const name = Buffer.from(f, 'utf8');
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(dosTime, 10);
    head.writeUInt16LE(dosDate, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(comp.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    locals.push(head, name, comp);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(dosTime, 12);
    cen.writeUInt16LE(dosDate, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(offset, 42);
    centrals.push(cen, name);
    offset += head.length + name.length + comp.length;
  }
  const cenSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cenSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

function main() {
  if (!process.argv.includes('--skip-test')) {
    try {
      const tests = readdirSync(join(root, 'tests'))
        .filter((name) => name.endsWith('.mjs'))
        .map((name) => join(root, 'tests', name));
      execFileSync(process.execPath, ['--test', ...tests], { stdio: 'pipe' });
      console.log('✓ 自检通过');
    } catch (error) {
      console.error(String(error.stdout || error));
      console.error('✗ 自检未通过，已停止打包（加 --skip-test 可跳过）');
      process.exit(1);
    }
  }
  const { outDir, manifest, files } = buildFirefox();
  const zip = makeZip(outDir, files);
  const out = join(root, 'dist', `gzh-sync-firefox-${manifest.version}.zip`);
  writeFileSync(out, zip);
  console.log(`✓ Firefox 目录 → ${relative(root, outDir)}`);
  console.log(`✓ AMO 上传包 ${files.length} 个文件，${(zip.length / 1024).toFixed(1)} KB → ${relative(root, out)}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main();
