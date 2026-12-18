/* PokeCatch小助手 —— 经过记录：小助手在游戏里做过的每一件事。
 *   每次在游戏里动手（操作层的每个动作）、每个自动流程的开始 / 经过 / 结束、一键托管的每一步，
 *   成没成、用了多久、没成的原因和当时游戏停在哪个页面 / 开着什么窗口。
 *   界面上只有「日志」页底下的「最近的经过」（v1.16 起，用户的要求：原来的「验证记录」应用、清单标记和导出都去掉了）。
 *   CHECKS 只是给记录打上功能的标签（rec.status 查某个功能最近一次成没成，测试脚本用）。
 * 只记在扩展自己的存储里，不上传。不记训练家的名字、编号和存档内容。
 */
(function (root) {
  'use strict';
  const PCC = root.PCC = root.PCC || {};
  const doc = root.document;
  const { esc, span } = PCC.util;
  const MAX = 1500;

  /* 要验证的功能。op：操作层的动作名（或它的开头）；其余由调用方直接带上清单的 id */
  const CHECKS = [
    { id: 'bloc', group: '每日活动（要登录账号）', name: '宝可方块首领：编队并攻击', op: /^宝可方块首领$/ },
    { id: 'candyType', group: '每日活动（要登录账号）', name: '糖果工厂：读到今天的属性', op: /^看糖果工厂今天的属性$/ },
    { id: 'candy', group: '每日活动（要登录账号）', name: '糖果工厂：编队并开始', op: /^糖果工厂$/ },
    { id: 'tower', group: '每日活动（要登录账号）', name: '对战塔：开始这一周的挑战', op: /^对战塔$/ },
    { id: 'raidDraw', group: '每日活动（要登录账号）', name: '团体战：揭晓今天的抽签' },
    { id: 'raidLook', group: '每日活动（要登录账号）', name: '团体战：读到今天的首领', op: /^看今天的团体战$/ },
    { id: 'raid', group: '每日活动（要登录账号）', name: '团体战：编队、选盟友、开打', op: /^团体战$/ },
    { id: 'raidLeave', group: '每日活动（要登录账号）', name: '团体战：到时限后退出', op: /^退出团体战$/ },
    { id: 'hostDaily', group: '一键托管', name: '托管里的「每日活动」这一步' },
    { id: 'evolve', group: '一键托管', name: '进化：在游戏的卡片上点进化', op: /^进化：/ },
    { id: 'buyCandy', group: '一键托管', name: '进化：在商店里买经验糖果', op: /^买 \d+ 个/ },
    { id: 'feedCandy', group: '一键托管', name: '进化：喂经验糖果喂到进化', op: /^喂糖果：/ },
    { id: 'hostEvo', group: '一键托管', name: '托管里的「进化」这一步' },
    { id: 'eliteZone', group: '一键托管', name: '精英：进入传说区域的精英档', op: /^进入传说区域/ , only: (e) => /精英/.test(e.s) },
    { id: 'eliteLeague', group: '一键托管', name: '精英：开始精英联盟', op: /^精英联盟/ },
    { id: 'gem', group: '一键托管', name: '精英联盟打赢后：宝石窗口点「以后再选」', op: /^宝石窗口/ },
    { id: 'hostElite', group: '一键托管', name: '托管里的「精英」这一步' },
    { id: 'hostLoot', group: '一键托管', name: '托管里的「一次性道具」这一步' },
    { id: 'hostShiny', group: '一键托管', name: '托管里的「异色狩猎」这一步' },
    { id: 'hostAppar', group: '一键托管', name: '托管里的「收集洛托姆」这一步' },
    { id: 'buyEvoItem', group: '一键托管', name: '进化：在商店里买进化道具并用掉', op: /^买道具进化：/ },
    { id: 'buddy', group: '一键托管', name: '宝可梦升级：把正在练的设为伙伴', op: /^设伙伴：/ },
    { id: 'wbLook', group: '世界首领（要登录账号）', name: '读到世界首领的卡片', op: /^看世界首领$/ },
    { id: 'wbAttack', group: '世界首领（要登录账号）', name: '护盾期：把当天的攻击打完', op: /^世界首领：攻击$/ },
    { id: 'wbCapture', group: '世界首领（要登录账号）', name: '护盾破了：进阿尔宙斯的区域', op: /^世界首领：去打阿尔宙斯$/ },
    { id: 'hostWb', group: '世界首领（要登录账号）', name: '托管里的「世界首领」这一步' },
    { id: 'teamApply', group: '队伍预设与探险', name: '保存的队伍：应用到游戏', op: /^更换冒险队伍$/ },
    { id: 'underTake', group: '队伍预设与探险', name: '自动探险：领回探险队', op: /^领回 / },
    { id: 'underSend', group: '队伍预设与探险', name: '自动探险：派出探险队', op: /^派出 / },
    { id: 'presetUnder', group: '队伍预设与探险', name: '地下通道：用上了预设的队伍' },
    { id: 'presetCandy', group: '队伍预设与探险', name: '糖果工厂：用上了预设的队伍' },
    { id: 'recUpdate', group: '游戏守护', name: '游戏更新弹窗：点「重新加载」', op: /^游戏更新：/ },
    { id: 'recTitle', group: '游戏守护', name: '刷新后的标题画面：点「继续」', op: /^标题画面：/ },
  ];
  const KIND = { op: '操作', run: '流程', host: '托管', note: '备注', sys: '系统' };

  const rec = PCC.rec = { list: [], CHECKS };
  let timer = 0;
  const flush = () => { timer = 0; try { PCC.store.set('rec', rec.list); } catch (e) { /* 存不下就只留在内存里 */ } };
  const touch = () => { if (!timer) timer = root.setTimeout(flush, 10000); };
  rec.flush = () => { if (timer) root.clearTimeout(timer); flush(); };
  try {
    root.addEventListener('pagehide', () => { if (timer) rec.flush(); });
    doc.addEventListener('visibilitychange', () => { if (doc.hidden && timer) rec.flush(); });
  } catch (e) { /* ignore */ }
  /* 当时游戏停在哪：页面、开着的窗口（只取类名）、是不是在等登录 */
  function where() {
    try {
      const screen = (doc.querySelector('.screen.active') || {}).id || '';
      const modal = Array.from(doc.querySelectorAll('#modal-root > *')).map((m) => String(m.className).replace(/\s+/g, '.')).join(' + ');
      const bits = [screen.replace(/^screen-/, '') || '?'];
      if (modal) bits.push('窗口 ' + modal);
      if (doc.querySelector('body > .rc-fx, body > .hatch-fx')) bits.push('过场动画');
      if (doc.querySelector('#evt-pick.open')) bits.push('编队窗口开着');
      if (doc.querySelector('#screen-raid.active .ot-login')) bits.push('游戏要求登录');
      if (doc.hidden) bits.push('标签页在后台');
      return bits.join('，');
    } catch (e) { return ''; }
  }

  /* 记一条。ok：true / false = 成没成；不传 = 只是经过。check：对应清单里的哪一项 */
  rec.log = function (kind, text, ok, check, detail) {
    const e = { t: Date.now(), k: kind, s: String(text || '').slice(0, 300) };
    if (ok === true) e.ok = 1; else if (ok === false) e.ok = 0;
    if (check) e.c = check;
    if (detail) e.d = String(detail).slice(0, 400);
    rec.list.push(e);
    if (rec.list.length > MAX) rec.list.splice(0, rec.list.length - MAX);
    touch();
    return e;
  };
  /* 操作层每做完一个动作调用一次 */
  rec.op = function (label, ok, error, ms, lastStep) {
    const e = { s: label };
    const c = CHECKS.find((x) => x.op && x.op.test(label) && (!x.only || x.only(e)));
    const detail = ok ? '' : (error || '') + (lastStep ? ' @ ' + lastStep : '') + ' [' + where() + ']';
    return rec.log('op', label + (ms ? '（' + (ms / 1000).toFixed(1) + ' 秒）' : ''), ok, c ? c.id : '', detail);
  };
  /* 清单里某一项现在的状况：{ state: ok | bad | none, at, text } */
  rec.status = function (id) {
    for (let i = rec.list.length - 1; i >= 0; i--) {
      const e = rec.list[i];
      if (e.c === id && e.ok != null) return { state: e.ok ? 'ok' : 'bad', at: e.t, text: e.ok ? e.s : (e.d || e.s) };
    }
    return { state: 'none', at: 0, text: '' };
  };
  rec.clear = function () { rec.list = []; flush(); rec.session(); };
  rec.load = function () {
    const saved = PCC.store.get('rec');
    rec.list = Array.isArray(saved) ? saved.slice(-MAX) : [];
    PCC.store.remove('recMarks');
    rec.session();
  };
  /* 每次页面打开记一行环境，导出时好对照 */
  rec.session = function () {
    const a = PCC.store.settings.automation;
    rec.log('sys', '页面打开 · 小助手 ' + ((PCC.app && PCC.app.version) || '?') + ' · 节奏 ' + (a.pace === 'fixed' ? '固定 ' + a.fixedMs + 'ms' : '拟人') + ' · ' + root.location.hostname);
  };

  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (t) => { const d = new Date(t); return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); };
  /* 「日志」页底下的「最近的经过」：新的在上，放在固定高度的框里滑 */
  rec.recentHtml = function () {
    const now = Date.now(), recent = rec.list.slice(-200).reverse();
    return '<h2>最近的经过<small>共 ' + rec.list.length + ' 条' + (rec.list.length ? ' <button class="btn small" data-act="rec-clear" type="button">清空</button>' : '') + '</small></h2>' +
      '<div class="card flat logbox"><ul class="rows">' + (recent.length ? recent.map((e) =>
        '<li><span class="n">' + esc(now - e.t < 86400000 ? stamp(e.t).slice(6) : stamp(e.t)) + '</span><span class="m">' + (e.ok === 1 ? '<span class="good">✓</span> ' : e.ok === 0 ? '<span class="badc">✗</span> ' : '') + esc(e.s) +
        (e.d ? '<br><small>' + esc(e.d) + '</small>' : '') + '</span><small>' + (KIND[e.k] || '') + '</small></li>').join('') : '<li><span class="m dim">还没有记录。</span></li>') + '</ul></div>';
  };
  rec.install = function () {
    const ui = PCC.ui;
    ui.actions['rec-clear'] = () => { ui.ask({ title: '清空最近的经过？', yes: '清空', run: () => { rec.clear(); ui.render(true); } }); };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
