// 「自动交换清单」：玩家选好拿出去的精灵和想换来的种类，存着两份名单，并画出清单和选择窗口。挂单由 trade-auto.js 做
(() => {
  'use strict';

  const KEY = 'spiderTradeLists';
  const KEPT_KEYS = ['mineManualExcludedUids', 'mineManualReservedTeam', 'spiderFarmTeam', 'spiderSweepTeam', 'spiderTrainPicksV1'];
  const Model = SpiderTradeAutoModel, Link = SpiderTradeLink;
  // 「未收集」一次最多加这么多种，太长的名单排不动顺序。面板里每行先画前 STRIP 只，其余写总数
  const QUICK_MAX = 30, HOT_EACH = 5, PAGE = 160, STRIP = 10;

  // 每个账号一份：give [{uid, ok}]（ok 是选它时已经看过的提醒），want [{id, shiny, done}]；
  // giveRules、wantRules 按条件选（写法见 trade-auto-model.js），had 按条件换到过的，noUnown、noFurfrou、noVivillon 排除的几种（见模型里的 SKIPS）
  let lists = {}, kept = new Set(), training = new Set();
  // 只接受别的页面写来的名单，免得自己刚改的被旧内容盖掉
  const me = crypto.randomUUID();

  const listOf = account => lists[account] ||= { give: [], want: [] };
  const save = () => chrome.storage.local.set({ [KEY]: { by: me, lists } });
  const percent = odds => odds >= 0.995 ? '100%' : Math.max(1, Math.round(odds * 100)) + '%';

  // 地下通道里点了保留的、刷定点石和扫荡抓游走时临时换下来的，也算「留作别的队伍」；「只练这几只」里的另外写明
  function withKept(item) {
    const more = item.flags ? [['kept', kept], ['train', training]].filter(([flag, uids]) => uids.has(item.uid) && !item.flags.includes(flag)).map(([flag]) => flag) : [];
    return more.length ? { ...item, flags: [...item.flags, ...more] } : item;
  }
  const readKept = data => {
    const teams = data[KEPT_KEYS[1]];
    // 换队员之前原来的队伍：每个存档各记一支，以前只记一支的写法也认；扫荡的一个存档可能有两支
    const swapped = [data[KEPT_KEYS[2]], data[KEPT_KEYS[3]]].flatMap(saved => saved?.account ? [saved] : Object.values(saved || {})).flatMap(entry => [entry, ...Object.values(entry?.sides || {})]).flatMap(entry => entry?.team || []);
    kept = new Set([...(data[KEPT_KEYS[0]] || []), ...(Array.isArray(teams) ? teams : teams ? [teams] : []).flatMap(team => team?.uids || []), ...swapped]);
    training = new Set(data[KEPT_KEYS[4]]?.uids || []);
  };

  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (text, onclick, className) => Object.assign(make('button', className, text), { type: 'button', onclick });
  const picture = src => Object.assign(make('img'), { src: src || '', alt: '', loading: 'lazy', draggable: false });

  // 条件写成一句话
  const wishNames = () => globalThis.SpiderWish || { REGIONS: {}, TYPES: {} };
  function ruleText(rule, giving) {
    const { REGIONS, TYPES } = wishNames();
    return [rule.shiny ? '异色' : '普通', (rule.tiers || []).map(tier => Model.TIERS[tier]).join('、'), REGIONS[rule.reg], rule.type && TYPES[rule.type] && TYPES[rule.type] + '属性',
      giving ? (rule.low > 0 || rule.high < 100) && 'Lv.' + Math.max(1, rule.low || 1) + '～' + (rule.high ?? 100) : rule.hot && '市场热门', giving && rule.higher && '有更高形态的', giving && rule.lower && '有更低形态的', giving ? !rule.higher && !rule.lower && '有更好的同款留着的' : rule.need ? '没有的' : '有没有都要'].filter(Boolean).join(' · ');
  }

  // ---------- 选择窗口 ----------
  function openPicker(kind, account, changed) {
    const list = listOf(account), giving = kind === 'give', mine = giving ? list.give : list.want;
    // 按条件拿出去的也算上，种类下面才写得出换到的机会
    const givers = () => list.giveRules?.length ? Model.expand({ ...list, wantRules: [] }, (Link.ask({ cmd: 'box' })?.box || []).map(withKept), []).give : list.give;
    const reply = Link.ask(giving ? { cmd: 'box' } : { cmd: 'dex', uids: givers().map(entry => entry.uid) });
    if (!reply || reply.account !== account) return;
    // 种类默认按「以后还能进化几次」排，一样多的先放容易换到的；换不到的沉到最后
    const now = Date.now(), keyOf = item => giving ? item.uid : Model.goalKey(item), stages = Model.byStages(Model.NO_ODDS);
    const items = (giving ? reply.box.map(withKept) : reply.dex.map(item => ({
      ...item, odds: item.pair?.checked ? Model.outlook(item.pair, reply.rule, reply.speeds, now).odds : null,
    }))).sort(giving ? (a, b) => a.species - b.species || b.level - a.level : (a, b) => stages(a, b) || a.id - b.id);
    // 已经不在了的（放生、合成）顺手从名单里去掉
    const gone = new Set(giving ? Link.ask({ cmd: 'desk', uids: mine.map(entry => entry.uid), wants: [] })?.desk.gives.filter(give => give.where === 'gone').map(give => give.uid) : []);
    const chosen = new Map(mine.filter(entry => !gone.has(entry.uid)).map(entry => [keyOf(entry), entry]));
    let grew = false;
    const ruleKey = giving ? 'giveRules' : 'wantRules';
    const filter = { reg: '', type: '', hot: false, shiny: giving ? items.some(item => item.shiny && chosen.has(keyOf(item))) : false, tiers: new Set(), extra: false, higher: false, lower: false, picked: false, text: '', low: 0, high: 100, limit: PAGE };

    // 点了「排除」的，格子里不显示，一次加上时也不加
    const barred = item => Model.skipped(list, giving ? item.species : item.id, giving), allowed = test => items.filter(item => !barred(item) && test(item));
    const dialog = make('dialog', 'spider-tl-pick'), grid = make('div', 'spider-tl-grid'), foot = make('p', 'spider-tl-warn'), count = make('span', 'spider-tl-count'), said = make('span', 'spider-tl-said');
    dialog.setAttribute('aria-label', giving ? '拿出去的' : '想换来的');

    const commit = () => {
      const next = [...chosen.values()];
      if (giving) list.give = next; else list.want = next;
      void save();
      draw();
    };
    const add = item => { grew = true; chosen.set(keyOf(item), giving ? { uid: item.uid, ok: [...item.flags] } : { id: item.id, shiny: item.shiny }); };
    const addAll = (all, max = Infinity) => {
      // 拿出去时，3D 龙那三只只能一只一只亲手点
      const found = giving ? all.filter(item => !Model.handOnly(item)) : all, missed = giving ? all.filter(item => Model.handOnly(item) && !chosen.has(keyOf(item))).length : 0;
      const fresh = found.filter(item => !chosen.has(keyOf(item))), taken = fresh.slice(0, max);
      taken.forEach(add);
      said.textContent = !taken.length ? '没有可加的' : '加了 ' + taken.length + (giving ? ' 只' : ' 种') + (fresh.length > taken.length ? '，还有 ' + (fresh.length - taken.length) + ' 种没加' : '');
      if (missed) said.textContent += '；3D 龙系的 ' + missed + ' 只没有加，要换请在下面自己点';
      if (taken.length) filter.shiny = taken[0].shiny;
      commit();
    };

    let hotNow = null;
    const hotSet = () => hotNow ||= new Set(['true', 'false'].flatMap(shiny => Model.TIERS.flatMap((_, tier) => items.filter(item => String(item.shiny) === shiny && item.tier === tier).sort((a, b) => b.hot - a.hot).slice(0, 10).map(keyOf))));
    function matches(item) {
      const text = filter.text.trim().toLowerCase();
      if (barred(item)) return false;
      return (filter.picked ? chosen.has(keyOf(item)) : item.shiny === filter.shiny && (!filter.tiers.size || filter.tiers.has(item.tier)) && (!filter.reg || item.reg === filter.reg) && (!filter.type || !!item.types?.includes(filter.type)) &&
        (!filter.hot || hotSet().has(keyOf(item))) &&
        (!filter.higher || item.higher) && (!filter.lower || item.lower) && (!filter.extra || (giving ? !item.flags.includes('only') : !item.got))) &&
        (!giving || item.level >= filter.low && item.level <= filter.high) &&
        (!text || item.name.toLowerCase().includes(text) || String(giving ? item.species : item.id) === text.replace(/^#/, ''));
    }

    function cell(item) {
      const key = keyOf(item), box = button('', () => {
        if (chosen.has(key)) chosen.delete(key); else add(item);
        said.textContent = '';
        commit();
      }, 'spider-tl-cell');
      const flag = giving && item.flags.length ? Model.flagText(item.flags) : !giving && item.got ? '已有' : '';
      box.setAttribute('aria-pressed', chosen.has(key));
      box.append(picture(item.img), make('b', '', item.name), make('small', '', giving ? 'Lv.' + item.level + (item.rank ? ' · ' + item.rank + ' 阶' : '') : item.odds === null ? Model.TIERS[item.tier] : item.odds < 0.01 ? '换不到' : '约 ' + percent(item.odds)));
      if (flag) box.append(make('i', '', flag));
      if (item.ahead) box.title = '以后还能进化 ' + item.ahead + ' 次';
      return box;
    }

    const toggles = [];
    const chip = (text, isOn, flip) => {
      const node = button(text, () => { flip(); filter.limit = PAGE; draw(); }, 'spider-tl-chip');
      toggles.push([node, isOn]);
      return node;
    };

    // 按条件选的几条，点叉去掉
    function drawRules() {
      const mineRules = list[ruleKey] || [];
      rules.hidden = !mineRules.length;
      rules.replaceChildren(make('span', '', '按条件自动选'), ...mineRules.map(rule => {
        const node = button(ruleText(rule, giving) + ' ✕', () => { list[ruleKey] = mineRules.filter(other => !Model.sameRule(other, rule)); void save(); draw(); }, 'spider-tl-chip');
        node.setAttribute('aria-pressed', 'true');
        node.title = '去掉这一条';
        return node;
      }));
    }
    function addRule() {
      const rule = { shiny: filter.shiny, tiers: [...filter.tiers].sort(), reg: filter.reg, type: filter.type, ...giving ? { low: filter.low, high: filter.high, ...filter.higher ? { higher: true } : {}, ...filter.lower ? { lower: true } : {} } : { need: filter.extra, hot: filter.hot } };
      const mineRules = list[ruleKey] || [], again = mineRules.some(other => Model.sameRule(other, rule));
      if (again || mineRules.length >= Model.RULES_MAX) { said.textContent = again ? '这一条已经有了' : '最多 ' + Model.RULES_MAX + ' 条'; return; }
      list[ruleKey] = [...mineRules, rule];
      grew = true;
      const now = giving ? allowed(item => Model.giveHit(rule, item)).length : items.filter(item => matches(item)).length;
      said.textContent = '加好了，现在符合的有 ' + now + (giving ? ' 只' : ' 种') + '，以后自动更新';
      void save();
      draw();
    }

    function draw() {
      drawRules();
      for (const [node, isOn] of toggles) node.setAttribute('aria-pressed', isOn());
      const found = items.filter(matches), top = grid.scrollTop;
      grid.replaceChildren(...found.slice(0, filter.limit).map(cell));
      if (!found.length) grid.append(make('p', 'spider-tl-none', giving ? '没有符合的精灵。收藏的、寄放的、在地下的不能拿出去换。' : '没有符合的种类。'));
      if (found.length > filter.limit) grid.append(button('再显示 ' + Math.min(PAGE, found.length - filter.limit) + ' 个', () => { filter.limit += PAGE; draw(); }, 'spider-tl-more'));
      grid.scrollTop = top;
      count.textContent = '已选 ' + chosen.size + (giving ? ' 只' : ' 种');
      const picked = giving ? items.filter(item => chosen.has(item.uid)) : [], risky = picked.filter(item => item.flags.length);
      const halves = picked.filter(item => items.some(other => !chosen.has(other.uid) && other.species === item.species && other.shiny === item.shiny && other.level === item.level));
      const names = (found, text) => found.slice(0, 3).map(text).join('；') + (found.length > 3 ? '；等 ' + found.length + ' 只' : '');
      foot.textContent = (risky.length ? '留意：' + names(risky, item => Model.titleOf(item) + ' ' + Model.flagText(item.flags)) + '。换出去就没有了。' : '') +
        (halves.length ? names(halves, Model.titleOf) + ' 还有看上去一样的没选，分不清就不挂，要换请都选上。' : '');
      foot.hidden = !foot.textContent;
    }

    const search = Object.assign(make('input'), { type: 'search', placeholder: '搜名字或编号', oninput: () => { filter.text = search.value; filter.limit = PAGE; draw(); } });
    const bound = (key, label) => Object.assign(make('input'), { type: 'text', inputMode: 'numeric', value: filter[key] || 1, ariaLabel: label, onchange() {
      const level = Math.min(100, Math.max(0, parseInt(this.value, 10) || (key === 'low' ? 0 : 100)));
      filter[key] = level; this.value = level; draw();
    } });
    const head = make('header'), rules = make('div', 'spider-tl-tools spider-tl-rules'), tools = make('div', 'spider-tl-tools'), quick = make('div', 'spider-tl-tools');
    const higher = chip('有更高形态的', () => filter.higher, () => { filter.higher = !filter.higher; });
    higher.title = '同一条进化链上，您已经有更高形态的，只看低段的。例如有雷丘时的皮卡丘。普通和异色分开算';
    const lower = chip('有更低形态的', () => filter.lower, () => { filter.lower = !filter.lower; });
    lower.title = '同一条进化链上，您还有更低形态的，只看高段的。例如有皮卡丘时的雷丘。普通和异色分开算';
    head.append(make('b', '', giving ? '拿出去的' : '想换来的'), count, button('完成', () => dialog.close(), 'spider-tl-done'));
    tools.append(search, chip('普通', () => !filter.shiny, () => { filter.shiny = false; }), chip('异色', () => filter.shiny, () => { filter.shiny = true; }),
      ...Model.TIERS.map((name, tier) => chip(name, () => filter.tiers.has(tier), () => { if (!filter.tiers.delete(tier)) filter.tiers.add(tier); })),
      ...giving ? [] : [chip('市场热门', () => filter.hot, () => { filter.hot = !filter.hot; })],
      chip(giving ? '重复的' : '没有的', () => filter.extra, () => { filter.extra = !filter.extra; }), ...giving ? [higher, lower] : [], chip('已选的', () => filter.picked, () => { filter.picked = !filter.picked; }));
    if (giving) {
      const levels = make('label', 'spider-tl-levels', '等级');
      levels.append(bound('low', '最低等级'), '到', bound('high', '最高等级'));
      tools.append(levels);
    }
    const pick = (label, names, key) => {
      const select = make('select');
      select.setAttribute('aria-label', label);
      select.append(...[['', label], ...Object.entries(names)].map(([value, text]) => Object.assign(make('option', '', text), { value })));
      select.onchange = () => { filter[key] = select.value; filter.limit = PAGE; draw(); };
      return select;
    };
    tools.append(pick('不限地区', wishNames().REGIONS, 'reg'), pick('不限属性', wishNames().TYPES, 'type'), ...Object.entries(Model.SKIPS).filter(([, skip]) => skip.both || !giving).map(([name, skip]) => chip('排除' + skip.name, () => !!list[name], () => {
      list[name] = !list[name];
      if (list[name]) for (const [key, entry] of chosen) if (skip.hit(giving ? items.find(item => item.uid === entry.uid)?.species : entry.id)) chosen.delete(key);
      commit();
    })));
    const auto = button(giving ? '符合这些条件的都拿出去' : '符合这些条件的都要', addRule, 'spider-tl-done spider-tl-auto');
    auto.title = giving ? '以后新抓到的也算。在队伍、预设或保留名单里的，只有一只的，同种里最好的，都不会拿，3D 龙那三只（多边兽、多边兽２型、多边兽乙型）也不会自动拿，要换请自己点；点亮「有更高形态的」「有更低形态的」时，只剩一只也拿，不过同一家的低段和高段不会都拿走' : '以后图鉴更新也跟着变，换到的自动去掉';
    quick.append(auto, make('span', '', '或者一次加上'));
    if (giving) {
      // 等级或阶数最高的带着提醒，不会加进来；几只一样高的都加上，换到只剩一只时会先停下来问
      quick.append(button('重复的异色', () => addAll(allowed(item => item.shiny && !item.flags.length)), 'spider-tl-chip'), ...[['有更高形态的', { higher: true, lower: false }], ['有更低形态的', { higher: false, lower: true }]].map(([text, side]) => button(text, () => {
        // 照上面点亮的条件加。只剩一只也加；在队伍里、留作别用、升过阶的不替玩家加，留在下面的格子里自己点。低段和高段不会都加
        Object.assign(filter, { ...side, picked: false, limit: PAGE });
        const found = items.filter(matches), free = item => !item.flags.length || Model.spare(item, side), held = found.filter(item => !free(item) && !chosen.has(keyOf(item)));
        const can = found.filter(free), ok = new Set(Model.leaveOne(can.filter(item => !chosen.has(keyOf(item))), chosen.keys())), both = can.filter(item => !chosen.has(keyOf(item)) && !ok.has(item)).length;
        addAll(can.filter(item => ok.has(item) || chosen.has(keyOf(item))));
        if (both) said.textContent += '；有 ' + both + ' 只的另一段都已经选上了，没有加，免得一家都换掉';
        if (held.length) said.textContent += '；另有 ' + held.length + ' 只在队伍里、留作别用或升过阶，没有加，要换请在下面自己点';
      }, 'spider-tl-chip')));
    } else {
      const easy = found => [...found].sort((a, b) => Model.wantFirst(a, b) || a.hot - b.hot);
      const hottest = () => Model.TIERS.flatMap((_, tier) => filter.tiers.size && !filter.tiers.has(tier) ? []
        : allowed(item => item.shiny === filter.shiny && item.tier === tier).sort((a, b) => b.hot - a.hot).slice(0, HOT_EACH));
      quick.append(button('未收集', () => addAll(easy(allowed(item => !item.shiny && !item.got)), QUICK_MAX), 'spider-tl-chip'),
        button('未收集的异色', () => addAll(easy(allowed(item => item.shiny && !item.got)), QUICK_MAX), 'spider-tl-chip'),
        button('市场热门', () => addAll(hottest()), 'spider-tl-chip'));
    }
    quick.append(button('全部不选', () => { chosen.clear(); said.textContent = ''; commit(); }, 'spider-tl-chip'), said);
    dialog.append(head, tools, quick, rules, grid, foot);
    dialog.onclose = () => { dialog.remove(); changed(grew); };
    // 点窗口外面就关掉
    dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
    document.body.append(dialog);
    draw();
    dialog.showModal();
  }

  // ---------- 面板里的两行名单 ----------
  function create(host) {
    const open = kind => { if (host.account() && !host.busy()) openPicker(kind, host.account(), host.changed); };
    const tags = { give: make('div', 'spider-tl-tags'), want: make('div', 'spider-tl-tags') };
    const strips = { give: make('div', 'spider-tl-strip'), want: make('div', 'spider-tl-strip') }, drawn = {}, wide = {};
    // 按条件选出来的也画前几只，不然选了几百种却一个都看不见
    const autos = { give: make('div', 'spider-tl-strip spider-tl-autos'), want: make('div', 'spider-tl-strip spider-tl-autos') };
    strips.give.id = 'spider-trade-list-give';
    strips.want.id = 'spider-trade-list-want';
    let dragging = null;

    const body = make('div', 'spider-tl-body');
    const row = (name, kind, text) => {
      const line = make('div', 'spider-tl-row'), pick = button(text, () => open(kind));
      pick.id = 'spider-trade-list-pick-' + kind;
      line.append(make('b', '', name), pick, strips[kind], tags[kind], autos[kind]);
      return line;
    };
    body.append(row('拿出去的', 'give', '选精灵'), row('想换来的', 'want', '选种类'),
      make('p', 'spider-tl-help', '先换手选的，按「想换来的」从左到右，按住可以拖动顺序；再换符合条件的，先挑以后还能多次进化的，一样的先挑容易换到的。换成的和撤回的手续费都算花费，到期退回的不算。'));

    function chip(kind, src, title, small, off, done) {
      const node = make('span', 'spider-tl-chip-mon');
      node.append(picture(src), make('small', '', small));
      node.title = title;
      node.toggleAttribute('data-off', off);
      node.toggleAttribute('data-done', done);
      return node;
    }

    const UNITS = { give: ' 只', want: ' 种' };
    const giveChip = (uid, give, why = '') => [uid, give?.img, (give?.name ? Model.titleOf(give) : '不在了') + (why ? '：' + why : ''), why === '挂着' ? why : give?.level ? 'Lv.' + give.level : '？', !!why, false];
    const wantChip = (key, goal, note, done) => [key, goal?.img, (goal ? (goal.shiny ? '异色' : '') + goal.name : '') + (note?.why ? '：' + note.why : note?.odds ? '：每次约 ' + percent(note.odds) + ' 换到' : ''),
      done ? '换到了' : note?.odds ? percent(note.odds) : note?.why === '挂着' ? note.why : note ? '先等' : '…', !done && !note?.odds && note?.why !== '挂着', !!done];

    // 按条件选的那几条，和现在符合的前几只
    function drawRules(kind, rules, chips, total) {
      const key = JSON.stringify([rules, total, chips]);
      if (drawn[kind + 'Tags'] === key) return;
      drawn[kind + 'Tags'] = key;
      tags[kind].hidden = autos[kind].hidden = !rules.length;
      tags[kind].replaceChildren(...rules.map(rule => make('span', '', ruleText(rule, kind === 'give'))));
      autos[kind].replaceChildren(...chips.map(([, ...rest]) => chip(kind, ...rest)),
        make('small', '', !total ? '现在没有符合的，有了自动加上' : (total > chips.length ? '等 ' : '共 ') + total + UNITS[kind]));
    }

    function drawStrip(kind, chips, total) {
      const key = JSON.stringify([wide[kind], total, listOf(host.account())[kind + 'Rules']?.length || 0, chips.map(item => item.slice(1))]);
      if (drawn[kind] === key || dragging) return;
      drawn[kind] = key;
      const shown = wide[kind] ? chips : chips.slice(0, STRIP);
      strips[kind].replaceChildren(...shown.map(([id, ...rest]) => Object.assign(chip(kind, ...rest), { spiderKey: id })));
      if (total > STRIP) strips[kind].append(button(wide[kind] ? '收起' : '等 ' + total + UNITS[kind] + '，全部显示', () => { wide[kind] = !wide[kind]; host.redraw(); }, 'spider-tl-all'));
      if (!total && !listOf(host.account())[kind + 'Rules']?.length) strips[kind].append(make('em', '', '还没选'));
      if (kind === 'want' && chips.some(item => item[5])) strips.want.append(button('清掉换到的', () => {
        const list = listOf(host.account());
        list.want = list.want.filter(entry => !entry.done);
        void save();
        host.changed();
      }, 'spider-tl-all'));
    }

    // 拖动排顺序：手指和鼠标都走指针事件
    strips.want.onpointerdown = event => {
      const node = event.target.closest('.spider-tl-chip-mon');
      if (!node || event.button) return;
      event.preventDefault();
      dragging = node;
      node.setPointerCapture(event.pointerId);
      node.setAttribute('data-drag', '');
    };
    strips.want.onpointermove = event => {
      if (!dragging) return;
      const over = document.elementFromPoint(event.clientX, event.clientY)?.closest('.spider-tl-chip-mon');
      if (!over || over === dragging || over.parentNode !== strips.want) return;
      const after = dragging.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING;
      over[after ? 'after' : 'before'](dragging);
    };
    strips.want.onpointerup = strips.want.onpointercancel = () => {
      if (!dragging) return;
      dragging.removeAttribute('data-drag');
      dragging = null;
      const list = listOf(host.account()), order = [...strips.want.querySelectorAll('.spider-tl-chip-mon')].map(node => node.spiderKey);
      const place = entry => { const index = order.indexOf(Model.goalKey(entry)); return index < 0 ? order.length : index; };
      list.want = [...list.want].sort((a, b) => place(a) - place(b));
      drawn.want = null;
      void save();
      host.changed();
    };

    // desk 是游戏里的最新情况，choice 是配对的结果
    function render(account, desk, choice, found) {
      const list = listOf(account);
      const byHand = { give: new Set(list.give.map(entry => entry.uid)), want: new Set(list.want.map(Model.goalKey)) };
      drawRules('give', list.giveRules || [], (desk?.gives || []).filter(give => give.name && !byHand.give.has(give.uid)).slice(0, STRIP).map(give => giveChip(give.uid, give, choice?.gives[give.uid])), found?.give ?? 0);
      drawRules('want', list.wantRules || [], (desk?.goals || []).map(goal => [Model.goalKey(goal), goal]).filter(([key]) => !byHand.want.has(key)).slice(0, STRIP).map(([key, goal]) => wantChip(key, goal, choice?.goals[key])), found?.want ?? 0);
      drawStrip('give', list.give.map((entry, index) => giveChip(entry.uid, desk?.gives[index]?.uid === entry.uid ? desk.gives[index] : null, choice?.gives[entry.uid])), list.give.length);
      drawStrip('want', list.want.map(entry => {
        const key = Model.goalKey(entry);
        return wantChip(key, desk?.goals.find(item => Model.goalKey(item) === key), choice?.goals[key], entry.done);
      }), list.want.length);
    }

    return { body, render };
  }

  function load(saved) {
    lists = saved[KEY]?.lists || {};
    readKept(saved);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[KEY] && changes[KEY].newValue?.by !== me) lists = changes[KEY].newValue?.lists || {};
    if (KEPT_KEYS.some(key => changes[key])) void chrome.storage.local.get(KEPT_KEYS).then(readKept).catch(() => {});
  });

  globalThis.SpiderTradeList = { keys: [KEY, ...KEPT_KEYS], load, listOf, save, create, withKept };
})();
