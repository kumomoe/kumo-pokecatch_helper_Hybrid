// 选自己哪只异色去交换时，在每一格上写明：这个家族手里还有几只、最多留几只，换走会不会少了进化用的
(() => {
  'use strict';
  const FLAG = 'spiderTradeKeepEnabled', MARK = 'spider-keep';
  // 选宝可梦的窗口、交换页自己的挂单框、别人挂单的抽屉，要交出去的那一格游戏都标着 give
  const CELLS = '#modal-root .ot-pickdlg .ot-cell .ot-box.give, #screen-trade .ot-linkbox .ot-box.give, .ot-dr .ot-pair .ot-box.give';
  const enabled = () => { try { return localStorage.getItem(FLAG) !== '0'; } catch { return true; } };
  const names = () => window.__SPIDER_ROAD_NS__ || null;

  // 一个家族：held 每种各有几只，left 手里总数，limit 游戏最多让留几只，got/all 异色图鉴点亮了几种
  // near 是已经按家族挑好的异色，一次要看很多只时用，免得每只都把仓库翻一遍
  function familyOf(ns, id, near) {
    const { Game: G, FORMS } = ns, baseOf = value => FORMS?.baseOf?.(value) ?? value, base = baseOf(id), root = G.candyFamily(base);
    const members = G.famPlaces(base).filter(value => !FORMS?.isMega?.(value)), held = new Map();
    let left = 0;
    for (const mon of near || [...G.ownedMons(), ...G.tradingMons?.() || []]) {
      if (!mon?.shiny || mon.lent || G.candyFamily(baseOf(mon.id)) !== root) continue;
      left++;
      held.set(baseOf(mon.id), (held.get(baseOf(mon.id)) || 0) + 1);
    }
    const lit = value => !!G.shinyGot(value);
    return { root, members, held, left, limit: G.famPlaces(base).length + 1, all: members.length, got: members.filter(lit).length, lit, kids: value => G.familyKids(value).map(baseOf).filter(kid => members.includes(kid)) };
  }
  // 还差几只才能把没点亮的都进化出来：从最高阶往下数，手里已有的抵掉
  function gap(family, held) {
    const seen = new Set(), walk = value => {
      if (seen.has(value)) return 0;
      seen.add(value);
      const above = family.kids(value).reduce((sum, kid) => sum + walk(kid), 0), need = above || (family.members.includes(value) && !family.lit(value) ? 1 : 0);
      return need - Math.min(need, held.get(value) || 0);
    };
    return walk(family.root);
  }
  // 换走一只以后，没点亮的是不是就少了能进化过去的
  const without = (family, base) => new Map(family.held).set(base, Math.max(0, (family.held.get(base) || 0) - 1));
  const needed = (family, base) => gap(family, without(family, base)) > gap(family, family.held);
  // 「自动交换清单」用：给一只，说它是不是要留着进化。同一种只算一次。挂出去的当作已经走了，免得几笔同时挂时多拿
  function grower(ns) {
    const { Game: G, FORMS } = ns, baseOf = value => FORMS?.baseOf?.(value) ?? value, groups = new Map(), known = new Map();
    for (const mon of G.ownedMons()) if (mon?.shiny && !mon.lent) { const root = G.candyFamily(baseOf(mon.id)); groups.set(root, [...groups.get(root) || [], mon]); }
    return mon => {
      if (!mon.shiny) return false;
      const base = baseOf(mon.id);
      if (!known.has(base)) { try { known.set(base, needed(familyOf(ns, base, groups.get(G.candyFamily(base)) || []), base)); } catch { known.set(base, false); } }
      return known.get(base);
    };
  }
  function verdict(ns, id) {
    const family = familyOf(ns, id), base = ns.FORMS?.baseOf?.(id) ?? id, have = family.held.get(base) || 0, stock = '存' + family.left + '限' + family.limit;
    const tip = '这个家族手里有 ' + family.left + ' 只异色，游戏最多让留 ' + family.limit + ' 只；异色图鉴点亮了 ' + family.got + '/' + family.all + ' 种。';
    if (needed(family, base)) return { tone: 'no', text: '留着进化 ' + stock, tip: tip + '还有没点亮的要靠它进化，换走就得再抓一只。' };
    if (family.left <= 1) return { tone: 'warn', text: '仅1只 ' + stock, tip: tip + '换走以后，这个家族就一只异色都没有了。' };
    if (have <= 1) return { tone: 'warn', text: '这种仅1只 ' + stock, tip: tip + '家族里还有别的，但这一种只有它。' };
    return { tone: 'ok', text: (family.got >= family.all ? '齐' : '点亮') + family.got + '/' + family.all + ' ' + stock, tip };
  }
  window.SpiderTradeKeep = { verdict, familyOf, gap, grower };

  let known = new Map(), stamp = '';
  function draw() {
    const on = enabled(), boxes = on ? [...document.querySelectorAll(CELLS)] : [];
    if (!on) { document.querySelectorAll('.' + MARK).forEach(mark => mark.remove()); return; }
    if (!boxes.length) return;
    const ns = names(), G = ns?.Game;
    if (!G?.S || ['famPlaces', 'familyKids', 'candyFamily', 'ownedMons', 'shinyGot'].some(key => typeof G[key] !== 'function')) return;
    const now = G.S.mons.length + '|' + G.ownedMons().reduce((sum, mon) => mon?.shiny ? sum + mon.id : sum, 0);
    if (now !== stamp) { stamp = now; known = new Map(); }
    for (const box of boxes) {
      const id = Number(box.querySelector('img[data-id]')?.dataset.id), old = box.nextElementSibling?.classList.contains(MARK) ? box.nextElementSibling : null;
      if (!id || !box.querySelector('.shiny-ico')) { old?.remove(); continue; }
      if (!known.has(id)) try { known.set(id, verdict(ns, id)); } catch { known.set(id, null); }
      const info = known.get(id);
      if (!info) { old?.remove(); continue; }
      const mark = old || document.createElement('span');
      if (mark.textContent === info.text) continue;
      mark.className = MARK + ' is-' + info.tone;
      // 状态和数字各自不断开，格子窄时整段换行
      mark.replaceChildren(...info.text.split(' ').flatMap((part, i) => { const el = document.createElement('b'); el.textContent = part; return i ? [' ', el] : [el]; }));
      mark.title = info.tip;
      if (!old) box.after(mark);
    }
  }
  let queued = false;
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; try { draw(); } catch {} }); };
  function start() {
    if (!document.body) return void setTimeout(start, 300);
    new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('spider-trade-keep-change', later);
    later();
  }
  start();
})();
