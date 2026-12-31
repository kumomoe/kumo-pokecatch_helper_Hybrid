// 「蛋屋」页：蛋、许愿、托管三个分页，都看同一份数据
(() => {
  'use strict';
  const KEY = 'spiderEggPredictEnabled', COLS_KEY = 'spiderEggPredictCols', TOWER_KEY = 'spiderTowerEggArtEnabled', TAB_KEY = 'spiderHouseTab';
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const button = (text, className, click) => { const el = make('button', className, text); el.type = 'button'; el.onclick = click; return el; };
  const ROMAN = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'], pct = value => (value * 100).toFixed(2).replace(/\.?0+$/, '') + '%', round = (value, n = 1) => String(Number(value.toFixed(n)));
  const span = ms => { const min = Math.max(1, Math.ceil(ms / 60000)), hours = Math.floor(min / 60); return hours >= 48 ? '约 ' + Math.round(hours / 24) + ' 天' : hours ? hours + ' 小时' + (min % 60 ? ' ' + min % 60 + ' 分' : '') : min + ' 分'; };
  const later = at => { const ms = at - Date.now(); return ms < 60000 ? '马上就下' : ms < 3600000 ? '约 ' + Math.round(ms / 60000) + ' 分钟后下' : ms < 172800000 ? '约 ' + Math.round(ms / 3600000) + ' 小时后下' : '约 ' + Math.round(ms / 86400000) + ' 天后下'; };
  const BERRY = {'berry-oran':'橙橙果', 'berry-pecha':'桃桃果', 'berry-sitrus':'文柚果', 'belue-berry':'靛莓果'};
  // 许愿的东西：图标、写什么
  const GEODE = ['common', 'uncommon', 'rare', 'legendary', 'mega'], GEODE_NAME = ['常见', '少见', '罕见', '传说', '至尊'];
  const GIFT = {
    'berry-sitrus': ['../ui/berry-sitrus', '文柚果'], 'golden-razz-berry': ['golden-razz-berry', '金色蔓莓果'], 'exp-candy-big': ['exp-candy-big', '特大经验糖果'], money: ['../ui/coin-case', '金钱'], 'rare-candy': ['rare-candy', '神奇糖果'],
    geode: ['', '晶洞'], hatch: ['mystery-egg', '蛋全部孵好'], 'belue-berry': ['belue-berry', '靛莓果'], 'starf-berry': ['starf-berry', '星桃果'], levels: ['rare-candy', '寄放的全部升级'], egg: ['mystery-egg', '必闪蛋']
  };
  const giftIcon = gift => gift.key === 'geode' ? '../ui/underground/geode-' + GEODE[gift.t || 0] : GIFT[gift.key]?.[0] || gift.key;
  const giftShort = gift => gift.key === 'geode' ? GEODE_NAME[gift.t || 0] : gift.key === 'egg' ? '必闪蛋' : gift.key === 'hatch' ? '全孵好' : gift.key === 'levels' ? '升 ' + gift.n : gift.key === 'money' ? Math.round(gift.n / 1e4) + '万' : '×' + gift.n;
  const giftLong = gift => gift.key === 'geode' ? GEODE_NAME[gift.t || 0] + '晶洞' : gift.key === 'egg' ? '必闪蛋' + (gift.name ? '（异色' + gift.name + '）' : '') : gift.key === 'hatch' ? '蛋全部孵好' : gift.key === 'levels' ? '寄放的每只升 ' + gift.n + ' 级' : gift.key === 'money' ? Math.round(gift.n / 1e4) + ' 万金钱' : (GIFT[gift.key]?.[1] || gift.key) + ' ' + gift.n + ' 个';
  const prize = gift => gift?.key === 'egg' || gift?.key === 'geode' && gift.t === 4;

  function setup(send) {
    const $ = id => document.getElementById(id), module = $('house-module');
    let keeper = null, drawn = {}, marketAt = 0, picked = 0, tab = 'eggs';
    const changed = (name, value) => { const key = JSON.stringify(value); if (drawn[name] === key) return false; drawn[name] = key; return true; };
    const change = async patch => { await send('mega-egg-action', {patch}); await refresh(); };
    const text = (id, value) => { const el = $(id); if (el.textContent !== value) el.textContent = value; };

    /* ---------- 三个分页 ---------- */
    const tabs = [...module.querySelectorAll('[data-house]')];
    function show(next) {
      tab = next;
      for (const el of tabs) el.setAttribute('aria-pressed', String(el.dataset.house === tab));
      for (const pane of module.querySelectorAll('[data-house-pane]')) pane.hidden = pane.dataset.housePane !== tab;
      module.querySelector('.house-page').scrollTop = 0;
    }
    for (const el of tabs) el.onclick = () => { show(el.dataset.house); void chrome.storage.local.set({[TAB_KEY]:tab}).catch(() => {}); };
    show('eggs');
    chrome.storage.local.get(TAB_KEY).then(saved => { if (tabs.some(el => el.dataset.house === saved[TAB_KEY])) show(saved[TAB_KEY]); }).catch(() => {});

    /* ---------- 托管的开关 ---------- */
    const keepOn = $('egg-keep-on'), keepLeft = $('egg-keep-left'), speedLeft = $('egg-speed-left'), chips = [...module.querySelectorAll('[data-egg-set]')];
    // 弹窗开着时页面照常刷新，会把开关改回原样，所以先记下玩家点的是开还是关
    async function turn(on, more = {}) {
      if (on && !keeper?.settings.on && !await window.SpiderShinyConsent('孵蛋托管')) { keepOn.checked = false; return false; }
      await change({on, ...more});
      return true;
    }
    keepOn.onchange = () => void turn(keepOn.checked);
    for (const input of chips) input.onchange = () => void change({[input.dataset.eggSet]:input.checked});
    keepLeft.onchange = () => void change({keep:Number(keepLeft.value)});
    speedLeft.onchange = () => void change({speedKeep:Number(speedLeft.value)});
    $('egg-combo-go').onclick = () => tabs.find(el => el.dataset.house === 'nurse').click();
    const wish = SpiderWish.create($('egg-wish'), {
      kind:'egg', catalog:async () => (await send('mega-egg-catalog'))?.list,
      empty:'还没有愿望。搜名字加入，或在下面的市场热门里点一只。',
      quick:[{text:'全部未收集', title:'所有还没有异色的，先孵稀有的。蛋里那只有了、进化后的还没有，也会孵', wish:{t:'rule', need:'dex'}}],
      note(item) {
        if (!keeper?.plan) return null;
        const next=keeper.plan.find(row=>row.wish && (row.wishKey ? row.wishKey===SpiderWish.keyOf(item) : row.wish===SpiderWish.label(item)));
        if(next) {
          const when=next.index?'预计第 '+cellNo(next)+' 颗':'下一颗就是';
          return {text:when+(next.move?.borrow?' · 临时借用'+next.move.name:''),good:true};
        }
        if (item.t==='rule') return null;
        const egg=keeper.state?.wishEggs?.[item.id];
        if (egg && item.t==='mon') return {text:'游戏下出的是'+egg.name+'的蛋，不能直接指定此形态'};
        const fam=egg?.fam??item.fam, unavailable=keeper.taken?.[fam];
        if (keeper.full.includes(fam)) return {text:'异色已集齐'};
        if (keeper.borrowable?.includes(fam)) return {text:'可临时借用异色亲代，等合适的蛋'};
        if (keeper.shinyParents.includes(fam)) return {text:'有异色亲代，等合适的蛋'};
        if (unavailable) return {text:'异色'+unavailable.name+unavailable.text};
        return {text:keeper.have.includes(fam)?'缺异色亲代，很少能闪':'仓库里没有能当亲代的'};
      }
    });

    /* ---------- 蛋 ---------- */
    // 托管按「第几次下蛋」排，双胞胎一次两颗，这里换成第几颗
    const cellNo = row => keeper.cells.find(x => x.lay === row.index)?.n || row.index + 1;
    const rankOf = mon => mon?.rank ? ROMAN[mon.rank] + ' 阶' : '';
    function effect(mon) {
      const kinds = keeper.kinds || {}, {key, rank = 0} = mon, at = list => list[Math.min(list.length - 1, rank)], {state, wish:info} = keeper;
      if (key === 'eggs') return mon.shiny ? '异色率 ' + pct(state.base.parent) + ' → ' + pct(state.base.parent * (mon.ditto === undefined ? at(kinds.eggs.v) : state.sd)) : '有它才会下蛋';
      if (key === 'hatch') return round(at(kinds.hatch.v) / 60) + ' 小时孵好，' + at(kinds.hatch.two) + '% 双胞胎';
      if (key === 'find') return '每 ' + at(kinds.find.v) + ' 分钟捡一个加速果';
      if (key === 'seek') return (BERRY[mon.of] ? '捡' + BERRY[mon.of] : '捡树果');
      if (key === 'juice') return '加速果效果多 ' + Math.round(at(kinds.juice.v) * 100) + '%';
      if (key === 'wish') return info?.inside ? info.left ? span(info.left) + '后能许愿' : '现在就能许愿' : '一天许一次愿';
      if (key === 'lift') return '让另一只高一级';
      if (key === 'geode') return '约 ' + round(24 / at(kinds.geode.v)) + ' 颗晶洞一天';
      if (key === 'xp') return '寄放的多拿 ' + Math.round(at(kinds.xp.v) * 100) + '% 经验';
      if (key === 'typexp') return '同属性的多拿 ' + Math.round(at(kinds.typexp.v) * 100) + '% 经验';
      if (key === 'level') return '孵出来就是 ' + at(kinds.level.v) + ' 级';
      return ({money:'捡钱', sweet:'捡神奇糖果', candy:'捡经验糖果', copy:'重复另一只的效果', away:'离开更久也照常进行', spare:'自己喂加速果', polish:'晶洞更好'})[key] || '辅助';
    }
    function face(mon, big) { const el = make('span', 'house-face' + (big ? ' is-big' : '')); window.SpiderSprite?.(el, mon.id, mon.shiny); return el; }
    function slotOf(mon) {
      const el = make('div', 'house-slot'), body = make('div');
      if (!mon) { el.classList.add('is-empty'); el.append(make('span', 'quiet', '空着')); return el; }
      const head = make('div', 'house-slot-name');
      head.append(make('b', '', mon.name), ...mon.rank ? [make('span', 'house-tag is-gold', rankOf(mon))] : []);
      body.append(head, make('small', '', effect(mon) + (mon.left ? '。' + span(mon.left) + '后才能换' : '')));
      el.append(face(mon), body);
      return el;
    }
    function drawHero() {
      const {state, cells, plan, settings} = keeper, hit = cells.find(x => x.roll < state.base.parent * state.sd), berry = cells.find(x => x.kind === 'berry' || x.kind === 'pal'), title = $('egg-hero-title');
      const row = hit && plan[hit.lay], sub = [];
      if (hit) {
        title.replaceChildren(...hit.n === 1 ? ['下一颗就会闪'] : ['第 ', make('em', '', hit.n), ' 颗会闪']);
        sub.push(state.ditto ? later(row.at) : '要先放上百变怪');
        if (hit.any) sub.push('谁来下都闪'); else sub.push(row.move ? '到时换上' + (row.move.shiny ? '异色' : '') + row.move.name : row.name ? '由' + row.name + '来下' : '要由异色亲代来下');
        if (berry && berry.n < hit.n && settings.feed !== true) sub.push('喂靛莓果的话第 ' + berry.n + ' 颗就行');
      } else {
        title.textContent = cells.length ? '后面 40 颗都不闪' : '还看不到蛋';
        if (berry) sub.push('喂靛莓果的话第 ' + berry.n + ' 颗能闪');
      }
      text('egg-hero-sub', sub.join('，'));
    }
    function drawTell() {
      const {state, cells, plan} = keeper, cell = cells.find(x => x.n === picked) || cells.find(x => x.kind) || cells[0], box = $('egg-tell');
      box.hidden = !cell;
      if (!cell) return;
      const {parent, plain} = state.base, now = state.sd, best = state.sdBest, fed = cell.twin ? 2 : 1, twin = cells.find(x => x !== cell && x.lay === cell.lay), row = plan[cell.lay], pal = state.pool.find(x => x.id === 132);
      const layers = state.mons.filter(x => x.lays), say = [];
      const top = parent * now * (state.bx >= fed && cell.lay === 0 ? 2 : 1), good = cell.roll < top;
      say.push('这颗抽到 ' + (cell.roll * 100).toFixed(2) + '%。');
      if (cell.any) say.push('不到 ' + pct(plain) + '，谁来下都闪。');
      else if (cell.kind === 'sure') say.push('异色亲代到 ' + pct(parent) + ' 为止都闪，换上异色亲代就行。');
      else if (cell.kind === 'pal') say.push('普通百变怪到 ' + pct(parent) + ' 为止，不闪；' + (pal?.rank ? ROMAN[pal.rank] + ' 阶' : '') + '异色百变怪到 ' + pct(parent * best) + '，闪。下这颗蛋的时候它要在辅助位上。');
      else if (cell.kind === 'berry') say.push('再喂 ' + fed + ' 个靛莓果能到 ' + pct(parent * (cell.roll < parent * 2 ? 1 : best) * 2) + (cell.roll < parent * 2 ? '' : '，还要放着异色百变怪') + '，闪。要在下蛋之前喂。');
      else say.push('喂了靛莓果也只到 ' + pct(parent * best * 2) + '，换谁都不闪。');
      if (twin) say.push('它和第 ' + twin.n + ' 颗是双胞胎，同一个亲代，一起孵好。');
      if (row?.name && !row.ordinary && row.result !== 'none') say.push('托管会让它是' + row.name + (row.move ? '（' + (row.move.inPen ? '把' + row.move.name + '排到前面' : '换上' + (row.move.shiny ? '异色' : '') + row.move.name) + '）' : '') + '。');
      else if (layers.length) say.push('现在轮到' + layers[Math.floor(state.turns[cell.lay] * layers.length)].name + '来下。');
      if (!changed('tell', [cell.n, say, good, cell.kind])) return;
      const head = make('div');
      head.append(make('b', '', '第 ' + cell.n + ' 颗'), ...cell.kind ? [make('span', 'house-tag ' + (good ? 'is-ok' : 'is-gold'), good ? '现在的组合够了' : cell.kind === 'berry' ? '要喂靛莓果' : '现在的组合还不够')] : []);
      box.className = 'egg-tell' + (cell.kind ? ' is-' + cell.kind : '');
      box.replaceChildren(head, make('p', 'quiet', say.join('')));
    }
    const LABEL = {sure:'闪', pal:'闪百', berry:'靛莓'};
    function drawEggs() {
      const {state, cells, pace} = keeper, best = keeper.cells.find(x => x.kind);
      drawHero();
      if (changed('aides', [state.aides, state.aideSlots, keeper.wish?.left && Math.round(keeper.wish.left / 60000)])) {
        const list = [...state.aides].sort((x, y) => Number(y.ditto) - Number(x.ditto)), slots = Array.from({length:Math.max(state.aideSlots, list.length)}, (_, i) => slotOf(list[i]));
        $('egg-aides').replaceChildren(...slots.flatMap((el, i) => i ? [make('span', 'house-plus', '+'), el] : [el]));
      }
      const chosen = cells.some(x => x.n === picked) ? picked : best?.n || 1;
      if (changed('cells', [cells.map(x => [x.n, x.kind, x.twin]), chosen])) {
        $('egg-cells').replaceChildren(...cells.map(cell => {
          const el = button('', 'egg-cell' + (cell.kind ? ' is-' + cell.kind : '') + (cell.twin ? ' is-twin' : ''), () => { picked = cell.n; drawn.cells = ''; drawEggs(); });
          el.append(make('b', '', cell.n), ...cell.kind ? [make('small', '', cell.any ? '必闪' : LABEL[cell.kind])] : []);
          el.setAttribute('aria-pressed', String(cell.n === chosen));
          el.setAttribute('aria-label', '第 ' + cell.n + ' 颗' + (cell.kind ? '，' + ({sure:'异色亲代就闪', pal:'要放异色百变怪', berry:'要喂靛莓果'})[cell.kind] : '，不闪') + (cell.twin ? '，和前一颗是双胞胎' : ''));
          return el;
        }));
      }
      const pal = state.pool.find(x => x.id === 132 && x.shiny);
      $('egg-lg-pal').hidden = !pal;
      if (pal) text('egg-lg-pal-text', '放' + (pal.rank ? ROMAN[pal.rank] + ' 阶' : '') + '异色百变怪才闪');
      $('egg-lg-twin').hidden = !cells.some(x => x.twin);
      drawTell();
      const paceLine = paceText(keeper);
      if (changed('pace', paceLine)) $('egg-pace').textContent = paceLine;
      text('egg-nest-n', state.eggs.length + ' / ' + state.eggSlots + ' 格');
      if (changed('nests', state.eggs.map(x => [x.uid, x.shiny, x.ready, Math.round((x.at - Date.now()) / 60000)]))) {
        $('egg-nests').replaceChildren(...Array.from({length:Math.max(state.eggSlots, state.eggs.length)}, (_, i) => {
          const egg = state.eggs[i], el = make('div', 'egg-nest' + (egg ? egg.shiny || egg.two?.shiny ? ' is-shiny' : '' : ' is-empty'));
          if (!egg) { el.append(make('small', '', '空格')); return el; }
          el.append(face({id:egg.id, shiny:egg.shiny || egg.two?.shiny}), make('small', '', egg.ready ? '孵好了' : span(egg.at - Date.now())), ...egg.two ? [make('i', 'egg-two', '×2')] : []);
          return el;
        }));
      }
      drawGot(keeper.got || []);
    }
    // 上面的时间是怎么算的
    function paceText({settings, pace, state}) {
      if (!pace) return '';
      const idle = state.ditto ? '' : '辅助位上没有百变怪，现在不下蛋，时间从放上它以后算起。';
      const full = pace.waits ? '孵化器 ' + pace.slots + ' 格放满后，要等孵好的打开才会下下一颗。' : '';
      if (settings.speed && !pace.used) return idle + '加速果没有超过保留数的，按自然下蛋算。' + full;
      if (pace.used) return idle + '按喂加速果算' + (settings.on ? '' : '，要打开托管才会喂') + (pace.fed >= pace.count ? '，后面 ' + pace.count + ' 次都够喂。' : '，库存够喂 ' + pace.fed + ' 次，之后每颗约 4 小时。') + full;
      return idle + full;
    }

    /* ---------- 许愿 ---------- */
    const autoWish = $('wish-auto'), boost = $('wish-boost');
    autoWish.onchange = () => void change({wish:autoWish.checked});
    boost.onchange = () => void change({boost:boost.checked});
    $('wish-put').onclick = () => void turn(true, {combo:'wish', wish:true});
    $('wish-now').onclick = async () => { $('wish-now').disabled = true; const reply = await send('mega-egg-wish-now'); $('wish-now').disabled = false; text('wish-said', reply?.ok ? '许愿得到' + giftLong(reply.gift) + (reply.gift.name ? '：异色' + reply.gift.name : '') : reply?.text || reply?.error || '没许成'); await refresh(); };
    const narrow = matchMedia('(max-width:480px)');
    narrow.addEventListener?.('change', () => { drawn.wish = ''; if (keeper) drawWish(); });
    function drawWish() {
      const {wish:info, settings} = keeper;
      if (!info) return;
      const {star, rows, inside, left, helper} = info, hit = rows.findIndex(x => prize(x.own)), better = rows.findIndex(x => prize(x.up) && !prize(x.own)), title = $('wish-title');
      $('wish-body').hidden = !star;
      if (!star) { title.textContent = '手里没有基拉祈'; text('wish-sub', '抓到基拉祈以后，这里能看到后面 20 次许愿各得什么。'); $('wish-put').hidden = $('wish-now').hidden = true; return; }
      if (hit < 0) title.textContent = '后面 20 次没有至尊晶洞';
      else if (!hit) title.textContent = '这次许愿就出' + (rows[0].own.key === 'egg' ? '必闪蛋' : '至尊晶洞');
      else title.replaceChildren('再许 ', make('em', '', hit + 1), ' 次出' + (rows[hit].own.key === 'egg' ? '必闪蛋' : '至尊晶洞'));
      const others = [['egg', '必闪蛋'], ['geode', '至尊晶洞']].map(([key, name]) => [name, rows.flatMap((x, i) => prize(x.own) && x.own.key === key && i !== hit ? [i + 1] : [])]).filter(([, list]) => list.length).map(([name, list]) => name + (list.length && rows[hit]?.own.key === (name === '必闪蛋' ? 'egg' : 'geode') ? '还' : '') + '在第 ' + list.slice(0, 4).join('、') + ' 次');
      text('wish-sub', [inside ? left ? '下一次许愿：' + span(left) + '后' : '现在就能许愿' : (star.rank ? ROMAN[star.rank] + ' 阶' : '') + '基拉祈还没放上辅助位', ...others].join('。') + '。');
      $('wish-put').hidden = inside; $('wish-now').hidden = !(inside && left === 0);
      if (changed('wish', [rows, narrow.matches])) {
        const size = narrow.matches ? 5 : 10, blocks = [];
        for (let from = 0; from < rows.length; from += size) {
          const part = rows.slice(from, from + size), block = make('div', 'wish-grid');
          block.style.setProperty('--n', size);
          const line = (label, pick, other) => [make('span', 'wish-side', label), ...part.map(row => {
            const gift = pick(row), base = other(row), cell = make('div', 'wish-cell' + (gift.key !== base.key && label.startsWith('加上') ? ' is-new' : prize(gift) ? ' is-prize' : ''));
            window.SpiderItem?.(cell, giftIcon(gift)); cell.append(make('small', '', giftShort(gift)));
            cell.title = '第 ' + (rows.indexOf(row) + 1) + ' 次：' + giftLong(gift) + (gift.key === 'egg' ? '，按您现在的收藏算' : '');
            return cell;
          })];
          block.append(make('span', 'wish-side', '第几次'), ...part.map((_, i) => make('b', '', from + i + 1)), ...line('只放\n基拉祈', x => x.own, x => x.up), ...line('加上\n比克提尼', x => x.up, x => x.own));
          blocks.push(block);
        }
        $('wish-rows').replaceChildren(...blocks);
      }
      const tip = better >= 0 && rows[better];
      $('wish-tip').hidden = !tip;
      if (tip) {
        text('wish-tip-title', '第 ' + (better + 1) + ' 次放上比克提尼更值');
        text('wish-tip-text', giftLong(tip.own) + '会变成' + giftLong(tip.up) + '。代价：百变怪要让出位置至少 6 小时，约少下 1 到 2 颗蛋。' + (helper ? '' : '您手里还没有能用的比克提尼。'));
      }
      autoWish.checked = settings.wish; boost.checked = settings.boost; boost.disabled = !helper;
      text('wish-note', [keeper.house?.hopes, ...(keeper.wished || []).slice(0, 5).map(x => new Date(x.at).toLocaleString('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false}) + ' 得到' + giftLong(x))].filter(Boolean).join('\n'));
    }

    /* ---------- 组合 ---------- */
    const pics = list => { const box = make('span', 'combo-pics'); list.forEach((mon, i) => { if (i) box.append(make('i', 'house-plus', '+')); if (mon) box.append(face(mon)); else box.append(make('span', 'combo-ask', '？')); }); return box; };
    const daily = out => '一天约 ' + round(out.eggs) + ' 颗蛋，' + round(out.shiny) + ' 只异色';
    function comboText(row) {
      if (row.why) return row.why;
      if (row.key === 'train') return '寄放的经验更多，不下蛋';
      if (row.key === 'lift') return '每颗 ' + pct(row.out.odds) + '，' + daily(row.out);
      if (row.key === 'wish') return '一天许一次愿，' + round(row.out.shiny) + ' 只异色';
      if (row.key === 'geode') return '一天约 ' + round(row.out.geodes) + ' 颗晶洞，' + round(row.out.shiny) + ' 只异色';
      return daily(row.out);
    }
    function comboCard(key, name, desc, list, {on, tag, ban, off} = {}) {
      const card = make('div', 'combo' + (on ? ' is-on' : '') + (ban ? ' is-ban' : '') + (off ? ' is-off' : '')), pick = button('', 'combo-pick', () => void change({combo:key}));
      pick.append(pics(list), make('b', '', name), make('small', '', desc));
      pick.setAttribute('aria-pressed', String(!!on)); pick.disabled = !!off;
      card.append(pick);
      if (tag) card.append(make('span', 'house-tag is-on', tag));
      if (ban !== undefined) {
        const stop = button(ban ? '已禁' : '禁', 'combo-ban', () => void change({ban:ban ? keeper.settings.ban.filter(x => x !== key) : [...keeper.settings.ban, key]}));
        stop.setAttribute('aria-pressed', String(ban)); stop.title = ban ? '点一下，自动又能选它' : '禁了以后，自动不会选它；您自己点它照样能用'; stop.setAttribute('aria-label', (ban ? '取消禁用' : '禁用') + name);
        card.append(stop);
      }
      return card;
    }
    function drawCombos() {
      const {house, settings, state} = keeper, {rows} = house, pal = state.pool.find(x => x.id === 132), auto = !settings.combo || settings.combo === 'auto', now = rows.find(x => x.key === house.now);
      text('egg-combo-note', house.note || (settings.on ? '' : '打开托管以后，才会照您选的放'));
      if (!changed('combos', [house, settings.combo, settings.ban, settings.own, settings.on, pal?.uid, state.pool.map(x => x.uid)])) return;
      const usable = rows.filter(x => !x.why && !x.idle), rest = rows.filter(x => x.why || x.idle), listOf = row => row.key === 'train' ? row.pair.length > 1 ? row.pair : [{id:531, shiny:true}, {id:531}] : [pal || {id:132}, row.second || {id:row.icon}];
      const card = row => comboCard(row.key, row.name, row.idle ? row.idle : comboText(row), listOf(row), {on:settings.combo === row.key, tag:settings.combo === row.key ? '用它' : '', ban:row.ban, off:!!row.why});
      const idle = !settings.combo && house.second;
      $('egg-combos').replaceChildren(
        comboCard('auto', '自动挑', auto ? now && !idle ? '现在挑的是「' + now.name + '」' : idle ? '还没接管：' + house.second.name + '是您自己放的，先不动' : '没有能挑的' : '按库存在下面几种里挑出异色最多的', now ? listOf(now) : [pal || {id:132}, null], {on:auto, tag:auto ? '用它' : ''}),
        ...usable.map(card), comboCard('own', '自己搭', '两个位置各选一只', settings.own.length ? [0, 1].map(i => state.pool.find(x => x.uid === settings.own[i]) || null) : [null, null], {on:settings.combo === 'own', tag:settings.combo === 'own' ? '用它' : ''}));
      $('egg-combos-rest').hidden = !rest.length;
      text('egg-combos-rest-n', '现在用不上的 ' + rest.length + ' 种');
      $('egg-combos-idle').replaceChildren(...rest.map(card));
      $('egg-own').hidden = settings.combo !== 'own';
      if (settings.combo === 'own') $('egg-own').replaceChildren(...[0, 1].map(i => {
        const select = make('select'), other = state.pool.find(x => x.uid === settings.own[1 - i]);
        select.setAttribute('aria-label', '第 ' + (i + 1) + ' 个辅助位');
        select.append(new Option('不放', ''), ...state.pool.map(mon => {
          const bad = other && window.SpiderEggCombos.clash(keeper.kinds, other, mon), option = new Option((mon.shiny ? '异色' : '') + mon.name + (mon.rank ? ' ' + rankOf(mon) : '') + '：' + (bad || effect({...mon})), mon.uid);
          option.disabled = !!bad;
          return option;
        }));
        select.value = settings.own[i] || '';
        select.onchange = () => { const own = [settings.own[0] || '', settings.own[1] || '']; own[i] = select.value; void change({own}); };
        return select;
      }));
    }
    function drawNurse() {
      const {settings, state, note, log} = keeper;
      keepOn.checked = settings.on;
      text('egg-keep-note', settings.on ? note || '正在看下一颗蛋' : '打开后自动放百变怪和亲代、开孵好的蛋，会闪的蛋按愿望单来下。不影响战斗。');
      for (const input of chips) input.checked = settings[input.dataset.eggSet];
      if (document.activeElement !== keepLeft) keepLeft.value = settings.keep;
      if (document.activeElement !== speedLeft) speedLeft.value = settings.speedKeep;
      drawCombos();
      if (changed('stock', state.berries)) { const el = $('egg-stock'); el.replaceChildren('有 ' + state.berries); }
      if (changed('speed', state.speed)) $('egg-speed-stock').replaceChildren(...state.speed.map(({key, minutes, have}) => { const el = make('span', 'egg-speed', '×' + have); el.title = BERRY[key] + '，少等 ' + minutes + ' 分钟'; window.SpiderItem?.(el, '../ui/' + key); return el; }));
      wish.refresh();
      if (changed('log', log)) $('egg-log').replaceChildren(...log.slice(0, 6).map(x => make('p', 'quiet', new Date(x.at).toLocaleTimeString('zh-CN', {hour:'2-digit', minute:'2-digit', hour12:false}) + ' ' + x.text)));
      $('egg-log-card').hidden = !log.length;
    }
    function draw() {
      const {error, state} = keeper;
      $('house-error').hidden = !error; text('house-error', error || '');
      if (error || !state) return;
      state.turns = keeper.turns;
      drawEggs(); drawWish(); drawNurse();
    }
    /* ---------- 出闪记录 ---------- */
    $('egg-got-clear').onclick = async () => { await send('mega-egg-got-clear'); await refresh(); };
    function drawGot(list) {
      const today = list.filter(row => new Date(row.at).toDateString() === new Date().toDateString()).length;
      text('egg-got-sum', list.length ? '今天孵出 ' + today + ' 只异色' + (list.length > 12 ? '，下面是最近 12 只' : '') : '从蛋里孵出来的每一只异色都会记在这里，自己孵的也算。');
      $('egg-got-clear').hidden = !list.length;
      if (!changed('got', list.slice(0, 12))) return;
      $('egg-got').replaceChildren(...list.slice(0, 12).map(({id, name, from, at, place}) => {
        const el = make('div', 'row road-row'), body = make('div', 'road-row-body');
        body.append(make('b', '', name), make('small', '', new Date(at).toLocaleString('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false}) + ' · ' + (place || (from === name ? '自家的蛋' : from + '的蛋'))));
        el.append(body);
        window.SpiderSprite?.(el, id, true);
        return el;
      }));
    }
    // 需求排名跟着游戏版本走，最新地区的加成每天才变一次，4 小时重算一次足够
    async function drawMarket() {
      if (Date.now() - marketAt < 4 * 3600000) return;
      const {at, tiers} = await send('mega-egg-market') || {};
      if (!tiers) return;
      marketAt = Date.now();
      $('egg-market-hot').replaceChildren(...tiers.flatMap(({tier, list}) => {
        const box = make('div', 'chips');
        box.append(...list.map(row => {
          const el = button(row.name, 'wish-hit', () => void wish.add([{t:'fam', id:row.fam, fam:row.fam, name:row.name}]));
          el.title = '加入孵蛋愿望单' + (row.collected ? '。您已有它的异色' : '');
          window.SpiderSprite?.(el, row.id, true);
          return el;
        }));
        return [make('span', 'opt-name', SpiderWish.TIERS[tier]), box];
      }));
      text('egg-market-time', new Date(at).toLocaleString('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false}) + ' 更新');
    }
    let asking = false;
    async function refresh() {
      if (asking) return;
      asking = true;
      try {
        const reply = await send('mega-egg-read');
        if (reply?.settings) { keeper = reply; draw(); if (!module.hidden) void drawMarket(); }
        else { $('house-error').hidden = false; text('house-error', reply?.error || '请打开并刷新 PokeCatch 游戏页。'); }
      } finally { asking = false; }
    }

    /* ---------- 游戏的培育屋里也标出来 ---------- */
    const toggle = $('egg-predict-toggle'), cols = [...document.querySelectorAll('[data-egg-col]')];
    const readMarks = () => chrome.storage.local.get([KEY, COLS_KEY]).then(data => { toggle.checked = data[KEY] === true; $('egg-predict-sub').hidden = !toggle.checked; for (const el of cols) el.checked = data[COLS_KEY]?.[el.dataset.eggCol] !== false; }).catch(() => {});
    toggle.onchange = () => { $('egg-predict-sub').hidden = !toggle.checked; void chrome.storage.local.set({[KEY]:toggle.checked}).catch(() => {}); };
    for (const el of cols) el.onchange = () => void chrome.storage.local.set({[COLS_KEY]:Object.fromEntries(cols.map(x => [x.dataset.eggCol, x.checked]))}).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes[KEY] || changes[COLS_KEY])) void readMarks(); });
    void readMarks();
    // 对战塔页面的立绘，由 game-opt-bridge.js 转告游戏页
    const towerArt = $('tower-egg-art-toggle');
    towerArt.onchange = () => { void chrome.storage.local.set({[TOWER_KEY]:towerArt.checked}).catch(() => {}); };
    chrome.storage.local.get(TOWER_KEY).then(saved => { towerArt.checked = saved?.[TOWER_KEY] !== false; }).catch(() => {});

    // 蛋屋开着时每 3 秒看一次；在别的页面时慢一些，只为总览里的「正在运行」
    let turns = 0;
    setInterval(() => { if (!document.hidden && (!module.hidden && !module.querySelector('button:active,select:focus') || keeper?.settings.on && ++turns % 5 === 0)) void refresh(); }, 3000);
    return { refresh };
  }

  window.SpiderEggPanel = { setup };
})();
