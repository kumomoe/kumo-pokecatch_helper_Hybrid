const {execFileSync} = require('node:child_process');
const fs = require('node:fs');

function collect(repo, entries = []) {
  const byTag = new Map(entries.map(entry => [entry.tag, entry]));
  const git = (args, options = {}) => execFileSync('git', args, {
    cwd: repo, windowsHide:true, stdio:['pipe','pipe','ignore'], ...options
  });
  let tags, objects;
  const dates = new Map();
  const files = ['update.json', '蛛-pokecatch助手缝合版/panel.html', 'PokeCatch-Mega石助手/panel.html'];
  try {
    const refs = git(['for-each-ref','--format=%(refname:short)%09%(creatordate:iso-strict)','refs/tags'],
      {encoding:'utf8'}).trim().split(/\r?\n/);
    for (const line of refs) {
      const [tag,date] = line.split('\t');
      // 重构版从 101 起；旧缝合版不再列出，也就不能回退
      if (Number(tag.match(/^v(\d+)(?:\.\d+){1,3}(?:-beta)?$/)?.[1]) > 100) dates.set(tag,date);
    }
    tags = [...dates.keys()].filter(tag => !byTag.get(tag)?.releasedAt);
    if (!tags.length) return [...byTag.values()];
    const input = tags.flatMap(tag => files.map(file => tag + ':' + file)).join('\n') + '\n';
    objects = git(['cat-file','--batch'], {input, maxBuffer:80 * 1024 * 1024});
  } catch {
    return [...byTag.values()];
  }
  let offset = 0;
  for (const tag of tags) {
    const version = tag.slice(1).replace(/-beta$/, '');
    const shown = version.replace(/^\d+/, major => major > 100 ? major - 100 : major);
    let notes = byTag.get(tag)?.notes;
    let releasedAt;
    for (const file of files) {
      const end = objects.indexOf(10,offset);
      const header = objects.toString('utf8',offset,end);
      offset = end + 1;
      const size = Number(header.match(/blob (\d+)$/)?.[1]);
      if (!Number.isFinite(size)) continue;
      const text = objects.toString('utf8',offset,offset + size);
      offset += size + 1;
      if (file === 'update.json') {
        try {
          const manifest = JSON.parse(text);
          if (String(manifest.version) === version && Number.isFinite(Date.parse(manifest.releasedAt))) releasedAt = manifest.releasedAt;
          if (!notes && String(manifest.version) === version && Array.isArray(manifest.changelog)) {
            const items = manifest.changelog.filter(note => typeof note === 'string' && note.trim());
            if (items.length) notes = items;
          }
        } catch { /* Older tags may lack update metadata. */ }
      } else if (!notes) {
        const dialog = text.match(/<dialog\b[^>]*\bid=["']release-notes["'][\s\S]*?<\/dialog>/)?.[0];
        const heading = dialog?.match(/<h[1-6][^>]*>([^<]+)<\/h[1-6]>/)?.[1];
        if (!heading?.match(/\d+(?:\.\d+)+/g)?.includes(shown)) continue;
        const items = [...dialog.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)]
          .map(([, note]) => note.replace(/<[^>]+>/g, '').replace(/\s+/g,' ').trim()).filter(Boolean);
        if (items.length) notes = items;
      }
    }
    if (notes) byTag.set(tag, {tag, releasedAt:releasedAt || dates.get(tag), notes});
  }
  return [...byTag.values()];
}

module.exports = collect;
if (require.main === module) {
  const [repo, dest] = process.argv.slice(2);
  fs.writeFileSync(dest, JSON.stringify(collect(repo), null, 2) + '\n');
}
