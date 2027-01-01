const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const collectReleaseHistory = require('./release-history.cjs');
const { signManifest } = require('./update-sign.js');

// Standard IEEE 802.3 CRC32 table
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTimeDate(date) {
  const yr = Math.max(1980, date.getFullYear()) - 1980;
  const mo = date.getMonth() + 1;
  const dy = date.getDate();
  const hr = date.getHours();
  const mi = date.getMinutes();
  const se = Math.floor(date.getSeconds() / 2);
  return {
    time: (hr << 11) | (mi << 5) | se,
    date: (yr << 9) | (mo << 5) | dy,
  };
}

function walkFiles(rootDir, prefix) {
  const out = [];
  const entries = fs.readdirSync(rootDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    const full = path.join(rootDir, e.name);
    const zipPath = prefix ? prefix + '/' + e.name : e.name; // Always POSIX forward slashes for PC + mobile browsers
    if (e.isDirectory()) {
      out.push(...walkFiles(full, zipPath));
    } else if (e.isFile()) {
      out.push({ full, zipPath });
    }
  }
  return out;
}

// 在页面里运行的脚本也列为可访问：老浏览器不认「在页面里运行」的写法时，compat.js 要靠它们的网址补插
function openMainFiles(manifest) {
  const main = manifest.content_scripts.filter(item => item.world === 'MAIN').flatMap(item => item.js);
  const open = manifest.web_accessible_resources[0];
  open.resources = [...new Set([...open.resources, ...main])];
  return manifest;
}

// 苹果（Orion）和火狐单独出包。两边的后台都可能不是 Service Worker，所以同时写上普通脚本的写法
const TARGETS = {
  orion: { label: '苹果', ext: 'zip', change() {} },
  firefox: {
    label: '火狐', ext: 'xpi',
    change(manifest) {
      delete manifest.background.service_worker;
      delete manifest.version_name;
      manifest.browser_specific_settings = {
        gecko: { id: 'kumo-pokecatch@addon.local', strict_min_version: '128.0' }, gecko_android: { strict_min_version: '128.0' },
      };
    },
  },
};
function targetManifest(manifest, target) {
  manifest.background = { scripts: ['update-mirrors.js', 'backup-store.js', 'online-count.js', manifest.background.service_worker], service_worker: manifest.background.service_worker };
  target.change(manifest);
  return manifest;
}

function packZip(srcDir, topFolderName, destZip, tag, releasedAt, manifestOverride) {
  fs.mkdirSync(path.dirname(destZip), { recursive: true });
  const files = walkFiles(srcDir, topFolderName);
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const top = topFolderName ? topFolderName + '/' : '';

  for (const f of files) {
    let raw = fs.readFileSync(f.full);
    if (manifestOverride && f.zipPath === top + 'manifest.json') {
      raw = Buffer.from(JSON.stringify(manifestOverride, null, 2) + '\n', 'utf8');
    }
    if (f.zipPath === top + 'release-history.json') {
      const entries = collectReleaseHistory(repoRoot, JSON.parse(raw));
      const notes = extractReleaseNotes(srcDir);
      const history = new Map(entries.map(entry => [entry.tag, entry]));
      if (notes.length && !tag.endsWith('-dev')) history.set(tag, {tag, releasedAt, notes});
      raw = Buffer.from(JSON.stringify([...history.values()], null, 2) + '\n', 'utf8');
    }
    const stat = fs.statSync(f.full);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const useStore = compressed.length >= raw.length;
    const body = useStore ? raw : compressed;
    const method = useStore ? 0 : 8;
    const crc = crc32(raw);
    const { time, date } = dosTimeDate(stat.mtime);
    const nameBuf = Buffer.from(f.zipPath, 'utf8');
    const flags = 0x0800; // UTF-8 filename flag

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(time, 10);
    lh.writeUInt16LE(date, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    localParts.push(lh, nameBuf, body);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE((3 << 8) | 20, 4); // Unix + 2.0
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(flags, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(time, 12);
    ch.writeUInt16LE(date, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  const zipBuf = Buffer.concat([...localParts, centralBuf, eocd]);
  fs.writeFileSync(destZip, zipBuf);
  console.log(`Packed ${files.length} files -> ${destZip} (${zipBuf.length.toLocaleString()} bytes)`);
  return zipBuf;
}

function extractReleaseNotes(srcDir) {
  try {
    const html = fs.readFileSync(path.join(srcDir, 'panel.html'), 'utf8');
    const dialogMatch = html.match(/<dialog[^>]*id="release-notes"[^>]*>([\s\S]*?)<\/dialog>/i);
    if (!dialogMatch) return [];
    const items = [];
    const liRe = /<li>([\s\S]*?)<\/li>/gi;
    let m;
    while ((m = liRe.exec(dialogMatch[1])) !== null) {
      const text = m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (text) items.push(text);
    }
    return items;
  } catch {
    return [];
  }
}

const repoRoot = path.resolve(__dirname, '..');
// 重构版从 1.0 重新计数：内部编号都加 100（1.0 记成 101.0），旧版 13.x 才认得出这是新版本。文件名和标签用内部编号，给人看的用 1.0
const shown = version => version.replace(/^\d+/, major => major > 100 ? major - 100 : major);
const releasedAt = new Date().toISOString();
// --beta：测试包，只能在 beta 分支打，会更新 update.json
// --dev：开发包。在 dev 分支上同样更新 update.json；在别的分支只生成本地 ZIP，不碰发布文件
if (process.argv[2] === '--beta' || process.argv[2] === '--dev') {
  const channel = process.argv[2].slice(2), label = channel === 'dev' ? '开发版' : '测试版';
  const args = process.argv.slice(3);
  const version = args[0];
  if (args.length !== 1 || !/^\d+\.\d+\.\d+\.\d+$/.test(version) ||
      version.split('.').some(part => Number(part) > 65535 || String(Number(part)) !== part) ||
      version === '0.0.0.0') {
    throw new Error('用法：node scripts/pack.js --' + channel + ' 101.0.0.1');
  }
  const branch = require('node:child_process').execFileSync('git', ['branch', '--show-current'], {
    cwd: repoRoot, encoding: 'utf8'
  }).trim();
  if (channel === 'beta' && branch !== 'beta') throw new Error('测试包只能在 beta 分支打包');
  const topName = '蛛-pokecatch助手缝合版';
  const srcDir = path.join(repoRoot, topName);
  const manifest = JSON.parse(fs.readFileSync(path.join(srcDir, 'manifest.json'), 'utf8'));
  manifest.version = version;
  manifest.version_name = shown(version) + ' ' + label;
  manifest.name = '蛛-重构版-v' + shown(version) + '（' + label + '）';
  manifest.action.default_title = manifest.name;
  openMainFiles(manifest);
  const tag = 'v' + version + '-' + channel;
  const zipPath = 'releases/kumo-pokecatch-' + tag + '.zip';
  const zipName = '蛛-重构版-v' + shown(version) + '-' + label + '.zip';
  const zip = packZip(srcDir, topName, path.join(repoRoot, 'outputs', 'Mega石发布', zipName), tag, releasedAt, manifest);
  if (channel === 'dev' && branch !== 'dev') return;
  fs.mkdirSync(path.join(repoRoot, 'releases'), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, zipPath), zip);
  const update = {
    channel, version, tag, zipPath, zipName,
    sha256: crypto.createHash('sha256').update(zip).digest('hex'),
    releasedAt,
    changelog: channel === 'dev' ? [] : extractReleaseNotes(srcDir)
  };
  fs.writeFileSync(path.join(repoRoot, 'update.json'), JSON.stringify(signManifest(update), null, 2) + '\n', 'utf8');
  console.log('Updated ' + channel + ' update.json and ' + zipPath);
  return;
}

// 手机专用包：node scripts/pack.js --for orion|firefox [输出文件]。只写一个压缩包，不动发布目录和 update.json。
// 清单放在压缩包最外层：这两种浏览器装的是压缩包本身，不解压
if (process.argv[2] === '--for') {
  const target = TARGETS[process.argv[3]];
  if (!target) throw new Error('用法：node scripts/pack.js --for orion|firefox [输出文件]');
  const srcDir = path.join(repoRoot, '蛛-pokecatch助手缝合版');
  const manifest = JSON.parse(fs.readFileSync(path.join(srcDir, 'manifest.json'), 'utf8'));
  const version = manifest.version_name || manifest.version;
  const dest = process.argv[4] || path.join(repoRoot, 'outputs', 'Mega石发布', `蛛-重构版-v${version}-${target.label}.${target.ext}`);
  packZip(srcDir, '', dest, 'v' + version, releasedAt, targetManifest(openMainFiles(manifest), target));
  return;
}

const srcDir = process.argv[2] || path.join(repoRoot, '蛛-pokecatch助手缝合版');
const manifest = JSON.parse(fs.readFileSync(path.join(srcDir, 'manifest.json'), 'utf8'));
const version = manifest.version;
const topName = process.argv[3] || '蛛-pokecatch助手缝合版';
const zipName = `蛛-重构版-v${shown(version)}.zip`;
const destZip = process.argv[4] || path.join(repoRoot, 'outputs', 'Mega石发布', zipName);

const zipBuf = packZip(srcDir, topName, destZip, 'v' + version, releasedAt, openMainFiles(manifest));

if (!process.argv[4]) {
  const relDir = path.join(repoRoot, 'releases');
  fs.mkdirSync(relDir, { recursive: true });
  for (const name of fs.readdirSync(relDir)) {
    if (/^kumo-pokecatch-v.*\.zip$/i.test(name)) {
      fs.unlinkSync(path.join(relDir, name));
    }
  }
  const relZipName = `kumo-pokecatch-v${version}.zip`;
  const relZipFull = path.join(relDir, relZipName);
  fs.writeFileSync(relZipFull, zipBuf);

  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
  const updateManifest = {
    name: '蛛-重构版',
    version: String(version),
    tag: `v${version}`,
    zipPath: `releases/${relZipName}`,
    zipName,
    sha256,
    releasedAt,
    changelog: extractReleaseNotes(srcDir),
  };
  const updateJsonPath = path.join(repoRoot, 'update.json');
  fs.writeFileSync(updateJsonPath, JSON.stringify(signManifest(updateManifest), null, 2) + '\n', 'utf8');
  console.log(`Updated ${updateJsonPath} & ${relZipFull} (sha256: ${sha256.slice(0, 16)}...)`);
}
