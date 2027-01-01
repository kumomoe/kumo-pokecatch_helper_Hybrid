// 愿望单：路闪和孵蛋各用一份。前半段是匹配规则（游戏页和面板共用），后半段是面板里的编辑界面
(() => {
  'use strict';
  if (globalThis.SpiderWish) return;
  const KEYS = {road:'spiderRoadWishV1', egg:'spiderEggWishV1'}, LIMIT = 60;
  const TIERS = {common:'常见', uncommon:'少见', rare:'稀有'}, TIER_RANK = {rare:0, uncommon:1, common:2};
  const REGIONS = {kanto:'关都', johto:'城都', hoenn:'丰缘', sinnoh:'神奥', unova:'合众', kalos:'卡洛斯'};
  const TYPES = {normal:'一般', fire:'火', water:'水', grass:'草', electric:'电', ice:'冰', fighting:'格斗', poison:'毒', ground:'地面',
    flying:'飞行', psychic:'超能力', bug:'虫', rock:'岩石', ghost:'幽灵', dragon:'龙', dark:'恶', steel:'钢', fairy:'妖精'};

  /* 三种写法：fam 整个进化家族，mon 只要这一种，rule 一类精灵 */
  // kind 是 road 时，以前的「有图鉴但没留的家族」按「盒子里没有的闪」算：一家每种都要能有一只，缺几只抓几只
  function clean(list, kind) {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).flatMap(item => {
      let wish = null;
      if (item?.t === 'rule') {
        wish = {t:'rule', need:kind === 'road' && item.need === 'gone' ? 'box' : ['dex','entry','fam','gone','box'].includes(item.need) ? item.need : '', reg:REGIONS[item.reg] ? item.reg : '',
          tier:TIERS[item.tier] ? item.tier : '', type:TYPES[item.type] ? item.type : '', ...item.hot === true && {hot:true}, ...item.home === true && REGIONS[item.reg] && {home:true}};
      } else if (['fam','mon'].includes(item?.t) && Number.isSafeInteger(item.id) && item.id > 0) {
        wish = {t:item.t, id:item.id, fam:Number(item.fam) || item.id, name:String(item.name || '#' + item.id).slice(0, 30)};
      }
      const key = wish && keyOf(wish);
      if (!wish || seen.has(key)) return [];
      seen.add(key);
      return [wish];
    }).slice(0, LIMIT);
  }
  const keyOf = wish => wish.t === 'rule' ? ['rule', wish.need, wish.reg, wish.tier, wish.type, wish.hot || '', ...wish.home ? ['home'] : []].join('|') : wish.t + '|' + (wish.t === 'fam' ? wish.fam : wish.id);
  // hot 是今天市场最抢手的家族，从高到低
  function match(wish, row, hot = []) {
    if (wish.t === 'mon') return row.id === wish.id;
    if (wish.t === 'fam') return row.fam === wish.fam || row.roadFam === wish.fam;
    return (wish.need !== 'entry' || !(row.entryCollected ?? row.collected)) && (wish.need !== 'fam' || row.famNew) && (wish.need !== 'gone' || row.famGone) && (wish.need !== 'box' || row.boxGain > 0) &&
      (!wish.hot || hot.includes(row.fam)) && facesOf(wish, row).length > 0;
  }
  // 这一条愿望看中的是哪几种。home 是按地区图鉴算，不管在哪里遇到；没有它就按遇到的地方算。找「未收集」的蛋时，进化后才有的（row.grow）也算
  function facesOf(wish, row) {
    const faces = wish.need === 'dex' ? [...row.collected ? [] : [row], ...row.grow || []] : [row];
    return faces.filter(face => (!wish.reg || (!wish.home && face.placeReg || face.reg) === wish.reg) && (!wish.tier || face.tier === wish.tier) && (!wish.type || face.types?.includes(wish.type)));
  }
  function label(wish) {
    if (wish.t !== 'rule') return wish.name;
    if (wish.hot) return '市场热门';
    const what = [REGIONS[wish.reg] && REGIONS[wish.reg] + (wish.home ? '图鉴' : ''), TIERS[wish.tier], wish.type && TYPES[wish.type] + '属性'].filter(Boolean).join('、');
    if (wish.home) return what + '未收集';
    if (wish.need === 'box') return (what && what + '，') + '盒子里没有的闪';
    return (what || '全部') + ({dex:'未收集', entry:'未收集（排除已开图鉴形态）', fam:'全新家族', gone:'有图鉴但没留的家族'}[wish.need] || '精灵');
  }

  /* ---------- 面板里的编辑界面 ---------- */
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const button = (text, className, click) => { const el = make('button', className, text); el.type = 'button'; el.onclick = click; return el; };

  // kind: road|egg；catalog() 返回可选的精灵；note(wish) 返回每一行右边的说明；quick 是一键加入的按钮
  function create(host, {kind, catalog, note = () => null, quick = [], empty}) {
    let list = [], species = [], query = '', picked = new Map(), whole = true, loaded = false;
    const rows = make('div', 'wish-rows'), adder = make('div', 'wish-add'), hint = make('p', 'quiet');
    const search = make('input'); search.type = 'search'; search.placeholder = '输入名字或编号，可以连选几只'; search.setAttribute('aria-label', '搜索精灵');
    const results = make('div', 'wish-results'), confirm = button('加入愿望单', 'primary', addPicked), scope = make('div', 'seg');
    const modes = [['整个家族', true, '进化前后哪一只都算'], ['只要这一种', false, '只认选中的这一种']].map(([text, value, title]) => {
      const el = button(text, '', () => { whole = value; drawAdder(); });
      el.title = title;
      scope.append(el);
      return [el, value];
    });
    const quickBox = make('div', 'chips');
    quickBox.append(...quick.map(({text, title, wish}) => {
      const el = button(text, 'wish-quick', () => void add([typeof wish === 'function' ? wish() : wish]));
      el.title = title || '';
      return el;
    }));
    const custom = make('div', 'wish-custom'), picks = {};
    for (const [name, title, map] of [['reg', '哪个地区都行', REGIONS], ['tier', '不限稀有度', TIERS], ['type', '不限属性', TYPES], ['need', '收没收集都行', {dex:'图鉴里没有的', fam:'整个家族都没有的', ...kind === 'road' ? {box:'盒子里没有的闪'} : {gone:'有图鉴但家族没留的'}}]]) {
      const select = picks[name] = make('select');
      select.setAttribute('aria-label', title);
      select.append(...[['', title], ...Object.entries(map)].map(([value, text]) => { const option = make('option', '', text); option.value = value; return option; }));
      custom.append(select);
    }
    custom.append(button('加入这一类', '', () => void add([{t:'rule', ...Object.fromEntries(Object.entries(picks).map(([name, el]) => [name, el.value]))}])));
    const more = make('details', 'wish-more');
    more.append(make('summary', '', '按条件加一整类'), custom);
    const line = make('div', 'line');
    line.append(search, scope, confirm);
    adder.append(line, results, quickBox, more);
    host.append(rows, adder, hint);

    const save = () => chrome.storage.local.set({[KEYS[kind]]:list});
    async function add(items) {
      const next = clean([...list, ...items], kind);
      const grown = next.length - list.length;
      hint.textContent = grown ? '' : next.length >= LIMIT ? '愿望单最多 ' + LIMIT + ' 条' : '已经在愿望单里了';
      list = next;
      drawRows();
      await save();
    }
    function addPicked() {
      const items = [...picked.values()].map(row => whole ? {t:'fam', id:kind === 'road' && row.roadFam || row.fam, fam:kind === 'road' && row.roadFam || row.fam,
        name:kind === 'road' && row.roadFam === 479 ? '洛托姆' : species.find(x => x.id === row.fam)?.name || row.name}
        : {t:'mon', id:row.id, fam:row.fam, name:row.name});
      picked = new Map();
      query = search.value = '';
      void add(items);
      drawAdder();
    }
    async function load() {
      if (loaded) return;
      const found = await catalog().catch(() => null);
      if (Array.isArray(found) && found.length) { species = found; loaded = true; drawAdder(); drawRows(true); }
    }
    search.onfocus = () => void load();
    search.oninput = () => { query = search.value.trim(); void load(); drawAdder(); };
    search.onkeydown = event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (picked.size) addPicked();
      else results.querySelector('button')?.click();
    };
    const usable = row => kind === 'egg' ? row.egg : row.wild;
    function drawAdder() {
      for (const [el, value] of modes) el.setAttribute('aria-pressed', String(whole === value));
      confirm.disabled = !picked.size;
      confirm.textContent = picked.size ? '加入 ' + picked.size + ' 只' : '加入愿望单';
      const text = query.toLowerCase(), number = Number(text);
      const alias = {479:'普通 本体 原形',47901:'加热 火 烤箱 微波炉',47902:'清洗 水 洗衣机',47903:'结冰 冰 冰箱',47904:'旋转 飞行 电风扇',47905:'切割 草 割草机'};
      const matches = row => number ? row.id===number || String(row.id).startsWith(text) :
        row.name.toLowerCase().includes(text) || alias[row.id]?.split(' ').some(key=>('洛托姆'+key).includes(text) || (key+'洛托姆').includes(text));
      const hits = !text ? [] : species.filter(row => usable(row) && (matches(row) || kind==='egg' && row.eggSources?.some(matches)))
        .sort((x, y) => Number(y.id === number) - Number(x.id === number) || Number(y.name === query) - Number(x.name === query) || x.id - y.id).slice(0, 12);
      const shown = [...new Map([...picked.values(), ...hits].map(row => [row.id, row])).values()];
      results.hidden = !shown.length && !text;
      results.replaceChildren(...shown.map(row => {
        const el = button('', 'wish-hit', () => { if (!picked.delete(row.id)) picked.set(row.id, row); drawAdder(); search.focus(); });
        el.setAttribute('aria-pressed', String(picked.has(row.id)));
        const source=kind==='egg' && text && !matches(row) && row.eggSources?.find(matches);
        el.append(make('span', '', source ? source.name+' → '+row.name : row.name), ...row.collected ? [make('small', '', '已有异色')] : []);
        window.SpiderSprite?.(el, row.id, true);
        return el;
      }));
      if (text && !shown.length) results.append(make('p', 'quiet', !loaded ? '正在读取精灵名单，请先打开游戏' : '没有找到，换个名字或编号试试'));
    }

    let drawn = '';
    function drawRows(force) {
      const notes = list.map(note), stamp = JSON.stringify([list, notes, species.length]);
      if (!force && stamp === drawn || drag) return;
      drawn = stamp;
      const focus = rows.contains(document.activeElement) && document.activeElement.className === 'wish-grip' ? document.activeElement.closest('.wish-row').dataset.key : '';
      rows.replaceChildren(...list.length ? list.map((wish, index) => {
        const el = make('div', 'row wish-row'), grip = button('', 'wish-grip', null), body = make('span', 'wish-name');
        el.dataset.key = keyOf(wish);
        grip.innerHTML = '<svg viewBox="0 0 8 14" aria-hidden="true"><path d="M2 2h.01M6 2h.01M2 7h.01M6 7h.01M2 12h.01M6 12h.01"/></svg>';
        grip.setAttribute('aria-label', label(wish) + '，第 ' + (index + 1) + ' 位。按上下方向键移动');
        grip.title = '拖动排序';
        grip.onkeydown = event => {
          const step = {ArrowUp:-1, ArrowDown:1}[event.key];
          if (!step || !list[index + step]) return;
          event.preventDefault();
          list.splice(index + step, 0, ...list.splice(index, 1));
          drawRows(); void save();
        };
        body.append(make('b', '', label(wish)), make('small', '', wish.t === 'fam' ? '整个家族' : wish.t === 'mon' ? '只要这一种' : wish.hot ? '每天自动更新' : '一整类'));
        const state = notes[index], side = make('span', 'wish-note' + (state?.good ? ' is-good' : ''), state?.text || '');
        const remove = button('移除', 'ghost', () => { list = list.filter(item => keyOf(item) !== keyOf(wish)); drawRows(); void save(); });
        remove.setAttribute('aria-label', '移除' + label(wish));
        el.append(make('i', 'wish-order', String(index + 1)), body, side, remove);
        if (wish.t !== 'rule') window.SpiderSprite?.(body, wish.id, true);
        el.prepend(grip);
        return el;
      }) : [make('p', 'quiet', empty)]);
      if (focus) [...rows.children].find(el => el.dataset.key === focus)?.querySelector('.wish-grip')?.focus();
    }

    // 按住左边的点拖动排序
    let drag = null;
    rows.addEventListener('pointerdown', event => {
      const grip = event.target.closest('.wish-grip');
      if (!grip || event.button) return;
      event.preventDefault();
      drag = {row:grip.closest('.wish-row'), id:event.pointerId};
      drag.row.classList.add('is-dragging');
      rows.setPointerCapture(drag.id);
    });
    rows.addEventListener('pointermove', event => {
      if (event.pointerId !== drag?.id) return;
      const over = [...rows.children].find(el => { const box = el.getBoundingClientRect(); return el !== drag.row && event.clientY > box.top && event.clientY < box.bottom; });
      if (over) over[drag.row.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING ? 'after' : 'before'](drag.row);
    });
    const drop = event => {
      if (event.pointerId !== drag?.id) return;
      drag.row.classList.remove('is-dragging');
      drag = null;
      const order = [...rows.children].map(el => el.dataset.key);
      list = list.slice().sort((x, y) => order.indexOf(keyOf(x)) - order.indexOf(keyOf(y)));
      drawRows(true); void save();
    };
    rows.addEventListener('pointerup', drop);
    rows.addEventListener('pointercancel', drop);

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[KEYS[kind]] && !drag) { list = clean(changes[KEYS[kind]].newValue, kind); drawRows(); }
    });
    void chrome.storage.local.get(KEYS[kind]).then(saved => { list = clean(saved[KEYS[kind]], kind); drawRows(); }).catch(() => {});
    drawAdder(); drawRows();
    return {add, load, refresh:() => drawRows(), get list() { return list; }};
  }

  globalThis.SpiderWish = {KEYS, TIERS, TIER_RANK, REGIONS, TYPES, clean, keyOf, match, facesOf, label, create};
})();
