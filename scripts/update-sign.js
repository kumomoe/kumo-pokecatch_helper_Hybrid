// 更新清单的签名。私钥存在仓库外的文件里、用口令锁着，绝不能提交；插件里只带公钥，用来核对。
// 生成新密钥：SPIDER_SIGN_PASS=口令 node scripts/update-sign.js new <密钥文件>
// 打包时要设好 SPIDER_SIGN_KEY=<密钥文件> 和 SPIDER_SIGN_PASS=口令
const crypto = require('crypto');
const fs = require('fs');

const SCRYPT = { N: 1 << 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const lockOf = (pass, salt) => crypto.scryptSync(pass, salt, 32, SCRYPT);
// 除签名以外的每一项都算在内，和 update-mirrors.js 里的写法必须一致
const textOf = manifest => JSON.stringify(Object.keys(manifest).filter(key => key !== 'signature').sort().map(key => [key, manifest[key]]));

function createKey(file, pass) {
  if (!pass) throw new Error('没有设置口令 SPIDER_SIGN_PASS');
  if (fs.existsSync(file)) throw new Error('密钥文件已经有了，不覆盖：' + file);
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), box = crypto.createCipheriv('aes-256-gcm', lockOf(pass, salt), iv);
  const data = Buffer.concat([box.update(privateKey.export({ type: 'pkcs8', format: 'der' })), box.final()]);
  const shown = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  fs.writeFileSync(file, JSON.stringify({ 用途: '蛛 更新包签名私钥，请勿外传，请另存一份备份', 公钥: shown, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: box.getAuthTag().toString('base64'), data: data.toString('base64') }, null, 2) + '\n', { flag: 'wx' });
  return shown;
}
function openKey(file, pass) {
  if (!file || !pass) throw new Error('没有签名密钥：请设置 SPIDER_SIGN_KEY（密钥文件）和 SPIDER_SIGN_PASS（口令）');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8')), bytes = key => Buffer.from(saved[key], 'base64');
  const box = crypto.createDecipheriv('aes-256-gcm', lockOf(pass, bytes('salt')), bytes('iv'));
  box.setAuthTag(bytes('tag'));
  try { return crypto.createPrivateKey({ key: Buffer.concat([box.update(bytes('data')), box.final()]), type: 'pkcs8', format: 'der' }); }
  catch { throw new Error('口令不对，打不开签名密钥'); }
}
function signManifest(manifest, file = process.env.SPIDER_SIGN_KEY, pass = process.env.SPIDER_SIGN_PASS) {
  const signature = crypto.sign('sha256', Buffer.from(textOf(manifest), 'utf8'), { key: openKey(file, pass), dsaEncoding: 'ieee-p1363' }).toString('base64');
  return { ...manifest, signature };
}
module.exports = { createKey, signManifest, textOf };
if (require.main === module) {
  if (process.argv[2] !== 'new' || !process.argv[3]) throw new Error('用法：SPIDER_SIGN_PASS=口令 node scripts/update-sign.js new <密钥文件>');
  console.log(createKey(process.argv[3], process.env.SPIDER_SIGN_PASS));
}
