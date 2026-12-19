const {execFileSync} = require('node:child_process');
const fs = require('node:fs');

function collect(repo, entries = []) {
  const byTag = new Map(entries.map(entry => [entry.tag, entry]));
  const git = (args, options = {}) => execFileSync('git', args, {
    cwd: repo, windowsHide:true, stdio:['pipe','pipe','ignore'], ...options
  });
  let tags, objects;
  const files = ['update.json', '蛛-pokecatch助手缝合版/panel.html', 'PokeCatch-Mega石助手/panel.html'];
  try {
    tags = git(['tag','--list'], {encoding:'utf8'}).trim().split(/\r?\n/)
      .filter(tag => /^v\d+(?:\.\d+){1,3}(?:-beta)?$/.test(tag) && !byTag.has(tag));
    if (!tags.length) return [...byTag.values()];
    const input = tags.flatMap(tag => files.map(file => tag + ':' + file)).join('\n') + '\n';
    objects = git(['cat-file','--batch'], {input, maxBuffer:80 * 1024 * 1024});
  } catch {
    return [...byTag.values()];
  }
  let offset = 0;
  for (const tag of tags) {
    const version = tag.slice(1).replace(/-beta$/, '');
    let notes;
    for (const file of files) {
      const end = objects.indexOf(10,offset);
      const header = objects.toString('utf8',offset,end);
      offset = end + 1;
      const size = Number(header.match(/blob (\d+)$/)?.[1]);
      if (!Number.isFinite(size)) continue;
      const text = objects.toString('utf8',offset,offset + size);
      offset += size + 1;
      if (notes) continue;
      if (file === 'update.json') {
        try {
          const manifest = JSON.parse(text);
          if (String(manifest.version) === version && Array.isArray(manifest.changelog)) {
            const items = manifest.changelog.filter(note => typeof note === 'string' && note.trim());
            if (items.length) notes = items;
          }
        } catch { /* Older tags may lack update metadata. */ }
      } else {
        const dialog = text.match(/<dialog\b[^>]*\bid=["']release-notes["'][\s\S]*?<\/dialog>/)?.[0];
        const heading = dialog?.match(/<h[1-6][^>]*>([^<]+)<\/h[1-6]>/)?.[1];
        if (!heading?.match(/\d+(?:\.\d+)+/g)?.includes(version)) continue;
        const items = [...dialog.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)]
          .map(([, note]) => note.replace(/<[^>]+>/g, '').replace(/\s+/g,' ').trim()).filter(Boolean);
        if (items.length) notes = items;
      }
    }
    if (notes) byTag.set(tag, {tag, notes});
  }
  return [...byTag.values()];
}

module.exports = collect;
if (require.main === module) {
  const [repo, dest] = process.argv.slice(2);
  fs.writeFileSync(dest, JSON.stringify(collect(repo), null, 2) + '\n');
}
