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
    $('egg-boost-skip').onclick = async () => { $('egg-boost-skip').disabled = true; await send('mega-egg-skip'); $('egg-boost-skip').disabled = false; await refresh(); };
    const nurseOn = $('egg-nurse-on');
    nurseOn.onchange = async () => { await send('mega-egg-nurse-action', {patch:{on:nurseOn.checked}}); await refresh(); };
    const wish = SpiderWish.create($('egg-wish'), {
      kind:'egg', catalog:async () => (await send('mega-egg-catalog'))?.list,
      empty:'还没有愿望。搜名字加入，或在下面的市场热门里点一只。',
      quick:[{text:'全部未收集', title:'所有还没有异色的，先孵稀有的。蛋里那只有了、进化后的还没有，也会孵', wish:{t:'rule', need:'dex'}},
        {text:'盒子里没有的闪', title:'让盒子里每种都能有一只，缺几只孵几只，进化能得到的也算。比如只有一只走路草，会再孵三只，留着进化成臭臭花、霸王花、美丽花。孵化器里等着的闪蛋也算有了。图鉴里有没有过都算；仓库、培育屋、地下通道里的和挂着交换的都算有', wish:{t:'rule', need:'box'}}],
      note(item) {
        if (!keeper?.plan) return null;
        // 指名要的手里已经有：游戏让每家多留一只，照旧孵，只写明
        const kept=item.t!=='rule' && {form:'已有这个形态的异色', mon:'已有它的异色'}[keeper.state?.wishKept?.[item.id]], fam0=keeper.state?.wishEggs?.[item.id]?.fam??item.fam, nest=item.t==='rule'?0:(keeper.state?.eggs||[]).filter(egg=>egg.fam===fam0).reduce((all,egg)=>all+Number(!!egg.shiny)+Number(!!egg.two?.shiny),0),
          add=text=>[kept, nest&&nest+' 颗会闪的在孵', text].filter(Boolean).join(' · ');
        const next=keeper.plan.find(row=>row.wish && (row.wishKey ? row.wishKey===SpiderWish.keyOf(item) : row.wish===SpiderWish.label(item)));
        if(next) {
          const when=next.index?'预计第 '+cellNo(next)+' 颗':'下一颗就是';
          return {text:add(when+(next.move?.borrow?' · 临时借用'+next.move.name:'')),good:true};
        }
        if (item.t==='rule') return null;
        const egg=keeper.state?.wishEggs?.[item.id];
        if (egg && item.t==='mon') return {text:'游戏下出的是'+egg.name+'的蛋，不能直接指定此形态'};
        const fam=egg?.fam??item.fam, unavailable=keeper.taken?.[fam];
        if (keeper.full.includes(fam)) return {text:'异色已集齐'};
        if (keeper.borrowable?.includes(fam)) return {text:add('可临时借用异色亲代，等合适的蛋')};
        if (keeper.shinyParents.includes(fam)) return {text:add('有异色亲代，等合适的蛋')};
        if (unavailable) return {text:'异色'+unavailable.name+unavailable.text};
        return {text:add(keeper.have.includes(fam)?'缺异色亲代，很少能闪':'仓库里没有能当亲代的')};
      }
    });

    /* ---------- 蛋 ---------- */
    // 托管按「第几次下蛋」排，双胞胎一次两颗，这里换成第几颗
    const cellNo = row => row.index + 1 + keeper.plan.slice(0, row.index).filter(x => x.twin).length;
    // 至少几阶的异色百变怪。没有阶的写「闪百」；第 7 档是五阶的再加比克提尼，它让另一只高一阶
    const TOP = 6, palText = need => need >= TOP ? 'Ⅴ 阶闪百＋比克提尼' : (need ? ROMAN[need] + ' 阶' : '') + '闪百';
    // 有比克提尼时低一阶也够；要用到它、手里又没有的写明
    const palMore = need => need >= TOP ? keeper.state.lifter ? '' : '您还没有比克提尼' : need > 0 && keeper.state.lifter ? '或' + (need > 1 ? ' ' + ROMAN[need - 1] + ' 阶' : '没有阶的') + '闪百＋比克提尼' : '';
    const rankOf = mon => mon?.rank ? ROMAN[mon.rank] + ' 阶' : '';
    function effect(mon) {
      const kinds = keeper.kinds || {}, {key, rank = 0} = mon, at = list => list[Math.min(list.length - 1, rank)], {state} = keeper;
      if (mon.lay) return '有它才会下蛋，随时能换' + (mon.shiny ? '。异色的放在这里不加异色机会，要放辅助位' : '');
      if (key === 'eggs') return '异色率 ' + pct(state.base.parent) + ' → ' + pct(state.base.parent * (mon.ditto === undefined ? at(kinds.eggs.v) : state.sd));
      if (key === 'hatch') return round(at(kinds.hatch.v) / 60) + ' 小时孵好，' + at(kinds.hatch.two) + '% 双胞胎，第二颗也占一个编号，后面的已经按它排好';
      if (key === 'find') return '每 ' + at(kinds.find.v) + ' 分钟捡一个加速果';
      if (key === 'money') return '一小时约 ' + round(at(kinds.money.v) / 1e4) + ' 万金钱';
      if (key === 'sweet') return '约 ' + round(24 / at(kinds.sweet.v)) + ' 颗神奇糖果一天';
      if (key === 'seek') return (BERRY[mon.of] ? '捡' + BERRY[mon.of] : '捡树果');
      if (key === 'juice') return '加速果效果多 ' + Math.round(at(kinds.juice.v) * 100) + '%';
      if (key === 'lift') return '让另一只高一级';
      if (key === 'geode') return '约 ' + round(24 / at(kinds.geode.v)) + ' 颗晶洞一天';
      if (key === 'xp') return '寄放的多拿 ' + Math.round(at(kinds.xp.v) * 100) + '% 经验';
      if (key === 'typexp') return '同属性的多拿 ' + Math.round(at(kinds.typexp.v) * 100) + '% 经验';
      if (key === 'level') return '孵出来就是 ' + at(kinds.level.v) + ' 级';
      return ({candy:'捡经验糖果', copy:'重复另一只的效果', away:'离开更久也照常进行', spare:'自己喂加速果', polish:'晶洞更好'})[key] || '辅助';
    }
    function face(mon, big) { const el = make('span', 'house-face' + (big ? ' is-big' : '')); window.SpiderSprite?.(el, mon.id, mon.shiny); return el; }
    function slotOf(mon, empty = '辅助位空着') {
      const el = make('div', 'house-slot'), body = make('div');
      if (!mon) { el.classList.add('is-empty'); el.append(make('span', 'quiet', empty)); return el; }
      const head = make('div', 'house-slot-name');
      head.append(make('b', '', mon.name), ...mon.rank ? [make('span', 'house-tag is-gold', rankOf(mon))] : []);
      body.append(head, make('small', '', effect(mon) + (mon.left ? '。' + span(mon.left) + '后才能换' : '')));
      el.append(face(mon), body);
      return el;
    }
    // 已经喂过果的那几颗，机会翻倍：一颗蛋用掉一份
    const fedOf = cell => keeper.state.bx > cell.k - keeper.cells[0].k ? 2 : 1;
    function drawHero() {
      const {state, cells, plan, settings} = keeper, hit = cells.find(x => x.roll < state.base.parent * state.sd * fedOf(x)), berry = cells.find(x => x.kind === 'berry' || x.kind === 'pal'), feeds = x => x.kind === 'berry' && x.need >= 0 ? '放 ' + palText(x.need) + '、再喂靛莓果的话' : '喂靛莓果的话', title = $('egg-hero-title');
      const row = hit && plan[hit.lay], sub = [];
      if (hit) {
        title.replaceChildren(...hit.n === 1 ? ['下一颗就会闪'] : ['第 ', make('em', '', hit.n), ' 颗会闪']);
        sub.push(state.ditto ? later(row.at) : '要先放上百变怪');
        if (hit.roll < state.base.plain * state.sd * fedOf(hit)) sub.push('谁来下都闪'); else sub.push(row.move ? '到时换上' + (row.move.shiny ? '异色' : '') + row.move.name : row.name ? '由' + row.name + '来下' : '要由异色亲代来下');
        if (berry && berry.n < hit.n && settings.feed !== true) sub.push(feeds(berry) + '第 ' + berry.n + ' 颗就行');
      } else {
        title.textContent = cells.length ? '后面 40 颗都不闪' : '还看不到蛋';
        if (berry) sub.push(feeds(berry) + '第 ' + berry.n + ' 颗能闪');
      }
      text('egg-hero-sub', sub.join('，'));
    }
    function drawTell() {
      const {state, cells, plan} = keeper, cell = cells.find(x => x.n === picked) || cells.find(x => x.kind) || cells[0], box = $('egg-tell');
      box.hidden = !cell;
      if (!cell) return;
      const {parent, plain} = state.base, now = state.sd, ranks = state.sdRanks?.length ? state.sdRanks : [state.sdBest], fed = cell.twin ? 2 : 1, twin = cells.find(x => x !== cell && x.lay === cell.lay), row = plan[cell.lay], pal = state.pool.find(x => x.id === 132);
      const layers = state.mons.filter(x => x.lays), say = [];
      const top = parent * now * fedOf(cell), good = cell.roll < top;
      say.push('这颗抽到 ' + (cell.roll * 100).toFixed(2) + '%。');
      if (cell.any) say.push('不到 ' + pct(plain) + '，谁来下都闪。');
      else if (cell.kind === 'sure') say.push('异色亲代到 ' + pct(parent) + ' 为止都闪，换上异色亲代就行。');
      else if (cell.need >= 0) {
        // 第 7 档要两只一起放；低一些的，低一阶的加比克提尼也一样
        const both = cell.need >= TOP, lower = cell.need ? '，或者' + (cell.need > 1 ? ' ' + ROMAN[cell.need - 1] + ' 阶的' : '没有阶的') + '加比克提尼' : '', rank = (both ? ' Ⅴ 阶' : ROMAN[cell.need] ? ' ' + ROMAN[cell.need] + ' 阶以上的' : '') + '异色百变怪' + (both ? '和比克提尼' : lower);
        const high = pal ? Math.min(5, pal.rank || 0) : -1, enough = high + Number(!!state.lifter) >= cell.need, mine = pal ? '您手里最高的是' + (pal.rank ? ' ' + ROMAN[pal.rank] + ' 阶' : '没有阶的') + (state.lifter ? '，也有比克提尼' : both || high + 1 === cell.need ? '，没有比克提尼' : '') + (enough ? '，够了。' : '，还不够。') : '您手里没有异色百变怪' + (both && !state.lifter ? '，也没有比克提尼' : '') + '。';
        say.push('异色亲代只到 ' + pct(parent) + '，不够。' + (cell.kind === 'pal' ? '要在辅助位放' + rank + '（到 ' + pct(parent * ranks[cell.need]) + '），或者喂 ' + fed + ' 个靛莓果。' : '喂了靛莓果也只到 ' + pct(parent * 2) + '，还必须在辅助位放' + rank + '，才能到 ' + pct(parent * 2 * ranks[cell.need]) + '，果和它' + (both ? '们' : '') + '都要有。') + '放在百变怪自己的位置不算。' + mine);
      } else if (cell.kind === 'berry' && good && fedOf(cell) > 1) say.push('已经喂了靛莓果，能到 ' + pct(top) + '，闪。');
      else if (cell.kind === 'berry') say.push('再喂 ' + fed + ' 个靛莓果能到 ' + pct(parent * 2) + '，闪。要在下蛋之前喂。');
      else say.push('喂靛莓果、放 Ⅴ 阶异色百变怪' + (ranks.length > TOP ? '和比克提尼' : '') + '也只到 ' + pct(parent * ranks.at(-1) * 2) + '，换谁都不闪。');
      if (twin) say.push('它和第 ' + twin.n + ' 颗是双胞胎，同一个亲代，一起孵好。');
      if (row?.name && !row.ordinary && row.result !== 'none') say.push('托管会让它是' + row.name + (row.move ? '（' + (row.move.inPen ? '把' + row.move.name + '排到前面' : '换上' + (row.move.shiny ? '异色' : '') + row.move.name) + '）' : '') + '。');
      else if (layers.length) say.push('现在轮到' + layers[Math.floor(state.turns[cell.lay] * layers.length)].name + '来下。');
      if (!changed('tell', [cell.n, say, good, cell.kind])) return;
      const head = make('div');
      head.append(make('b', '', '第 ' + cell.n + ' 颗'), ...cell.kind ? [make('span', 'house-tag ' + (good ? 'is-ok' : 'is-gold'), good ? '现在放着的就够' : cell.need >= 0 ? (cell.kind === 'berry' ? '必须 ' : '要 ') + palText(cell.need) + (cell.kind === 'berry' ? '＋靛莓果' : '或靛莓果') : '要喂靛莓果')] : []);
      box.className = 'egg-tell' + (cell.kind ? ' is-' + cell.kind : '');
      box.replaceChildren(head, make('p', 'quiet', say.join('')));
    }
    const narrow = matchMedia('(max-width:480px)');
    narrow.addEventListener?.('change', () => { drawn.wish = ''; if (keeper) { drawWish(); drawEggs(); } });
    // 手机上格子窄，「闪百」只写「百」
    const labelOf = cell => cell.any ? '必闪' : cell.kind === 'sure' ? '闪' : cell.kind === 'pal' ? cell.need >= TOP ? 'Ⅴ+比' : (ROMAN[cell.need] || (narrow.matches ? '闪' : '')) + (narrow.matches ? '百' : '闪百') : cell.need >= 0 ? cell.need >= TOP ? 'Ⅴ比莓' : (ROMAN[cell.need] || '百') + '+莓' : '靛莓';
    function drawEggs() {
      const {state, cells, pace} = keeper, best = keeper.cells.find(x => x.kind);
      drawHero();
      if (changed('aides', [state.aides, state.aideSlots, state.layer, state.ditto])) {
        // 百变怪自己的位置在最前面；异色百变怪放在辅助位时，那个位置空着也照样下蛋
        const list = [...state.aides].sort((x, y) => Number(y.ditto) - Number(x.ditto)), slots = [slotOf(state.layer && {...state.layer, lay:true}, state.ditto ? '百变怪的位置空着，辅助位那只就能下蛋' : '百变怪的位置空着，不下蛋'), ...Array.from({length:Math.max(state.aideSlots, list.length)}, (_, i) => slotOf(list[i]))];
        $('egg-aides').replaceChildren(...slots.flatMap((el, i) => i ? [make('span', 'house-plus', '+'), el] : [el]));
      }
      const chosen = cells.some(x => x.n === picked) ? picked : best?.n || 1;
      if (changed('cells', [cells.map(x => [x.n, x.kind, x.need, x.twin]), chosen, narrow.matches])) {
        $('egg-cells').replaceChildren(...cells.map(cell => {
          const el = button('', 'egg-cell' + (cell.kind ? ' is-' + cell.kind : '') + (cell.twin ? ' is-twin' : ''), () => { picked = cell.n; drawn.cells = ''; drawEggs(); });
          el.append(make('b', '', cell.n), ...cell.kind ? [make('small', '', labelOf(cell))] : []);
          el.setAttribute('aria-pressed', String(cell.n === chosen));
          el.setAttribute('aria-label', '第 ' + cell.n + ' 颗' + (cell.kind ? '，' + (cell.kind === 'sure' ? '异色亲代就闪' : cell.kind === 'pal' ? '要 ' + palText(cell.need) + '或靛莓果' : cell.need >= 0 ? '必须 ' + palText(cell.need) + '加靛莓果' : '要喂靛莓果') : '，不闪') + (cell.twin ? '，和前一颗是双胞胎' : ''));
          return el;
        }));
      }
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
      const idle = state.ditto ? '' : '没有放百变怪，现在不下蛋，时间从放上它以后算起。';
      const full = pace.waits ? '孵化器 ' + pace.slots + ' 格放满后，要等孵好的打开才会下下一颗。' : '';
      if (settings.speed && !pace.used) return idle + '加速果没有超过保留数的，按自然下蛋算。' + full;
      if (pace.used) return idle + '按喂加速果算' + (settings.on ? '' : '，要打开托管才会喂') + (pace.fed >= pace.count ? '，后面 ' + pace.count + ' 次都够喂。' : '，库存够喂 ' + pace.fed + ' 次，之后每颗约 4 小时。') + full;
      return idle + full;
    }

    /* ---------- 许愿 ---------- */
    const autoWish = $('wish-auto');
    autoWish.onchange = () => void change({wish:autoWish.checked});
    $('wish-raise').onchange = () => void change({raise:$('wish-raise').checked});
    $('wish-now').onclick = async () => { $('wish-now').disabled = true; const reply = await send('mega-egg-wish-now'); $('wish-now').disabled = false; text('wish-said', reply?.ok ? '许愿得到' + giftLong(reply.gift) + (reply.gift.name ? '：异色' + reply.gift.name : '') + (reply.said || '') : reply?.text || reply?.error || '没许成'); await refresh(); };
    function drawWish() {
      const {wish:info, settings} = keeper;
      if (!info) return;
      const {star, rows, left, reset} = info, hit = rows.findIndex(x => prize(x.own)), title = $('wish-title');
      // 从下一次能许的那天起，一天一次。今天还没许的，第 2 次从换天那一刻算起
      const dayOf = i => { const day = new Date(Date.now() + (left || !i || !reset ? (left || 0) + i * 864e5 : reset + (i - 1) * 864e5)); return day.getMonth() + 1 + '/' + day.getDate(); };
      $('wish-body').hidden = !star; $('wish-now').hidden = !(star && left === 0);
      if (!star) { title.textContent = '手里没有基拉祈'; text('wish-sub', '抓到基拉祈以后，这里能看到后面 20 次许愿各得什么。'); return; }
      if (hit < 0) title.textContent = '后面 20 次没有至尊晶洞';
      else if (!hit) title.textContent = '这次许愿就出' + giftLong(rows[0].own);
      else title.replaceChildren('再许 ', make('em', '', hit + 1), ' 次出' + giftLong(rows[hit].own));
      const others = [['egg', '必闪蛋'], ['geode', '至尊晶洞']].map(([key, name]) => [name, rows.flatMap((x, i) => prize(x.own) && x.own.key === key && i !== hit ? [i + 1] : [])]).filter(([, list]) => list.length).map(([name, list]) => name + (list.length && rows[hit]?.own.key === (name === '必闪蛋' ? 'egg' : 'geode') ? '还' : '') + '在第 ' + list.slice(0, 4).join('、') + ' 次');
      text('wish-sub', [left ? '今天许过了，' + span(left) + '后能许下一次' : '今天还没许', ...others].join('。') + '。');
      if (changed('wish', [rows, narrow.matches, dayOf(0)])) {
        const size = narrow.matches ? 5 : 10, blocks = [];
        for (let from = 0; from < rows.length; from += size) {
          const part = rows.slice(from, from + size), block = make('div', 'wish-grid');
          block.style.setProperty('--n', size);
          block.append(make('span', 'wish-side', '最早'), ...part.map(row => { const el = make('b', '', dayOf(rows.indexOf(row))); el.title = '第 ' + (rows.indexOf(row) + 1) + ' 次'; return el; }), make('span', 'wish-side', '得到'), ...part.map(({own}) => {
            const cell = make('div', 'wish-cell' + (prize(own) ? ' is-prize' : ''));
            if (!own) return cell;
            // 必闪蛋是谁也定好了，直接画出来
            if (own.id) window.SpiderSprite?.(cell, own.id, true); else window.SpiderItem?.(cell, giftIcon(own));
            cell.append(make('small', '', own.id ? '必闪' : giftShort(own)));
            cell.title = giftLong(own) + (own.id ? '。按您现在的收藏算，收了新的异色会变' : '');
            return cell;
          }));
          blocks.push(block);
        }
        $('wish-rows').replaceChildren(...blocks);
        const eggs = rows.flatMap(({own}, i) => own?.id ? [dayOf(i) + ' ' + own.name] : []);
        $('wish-eggs').hidden = !eggs.length; text('wish-eggs', '必闪蛋孵出：' + eggs.join('，') + '。按您现在的收藏算，收了新的异色会变');
      }
      autoWish.checked = settings.wish;
      // 全部升级的那一次是哪天、到时换上谁，先写出来
      $('wish-raise').checked = settings.raise !== false;
      const up = rows.findIndex(x => x.own?.key === 'levels'), many = rows[up]?.own?.n, who = (info.lift || []).map(x => (x.rank ? ROMAN[x.rank] + ' 阶' : '') + (x.shiny ? '异色' : '') + x.name + '（' + x.level + ' 级）').join('、');
      text('wish-raise-who', up < 0 ? '后面 20 次没有全部升级。' : (up || left ? dayOf(up) : '这次') + '是寄放的各升 ' + many + ' 级。' + (settings.raise === false ? '没开上面的开关，升现在寄放着的。' : who ? '按现在算会换上：' + who + '。要用这里的「现在许愿」或者每天自动许愿，在游戏里自己点许愿不会换。' : '没有能升级的精灵。'));
      text('wish-note', [keeper.hopes, ...(keeper.wished || []).slice(0, 5).map(x => new Date(x.at).toLocaleString('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false}) + ' 得到' + giftLong(x))].filter(Boolean).join('\n'));
    }

    /* ---------- 排班表：接下来的蛋由谁下、要做什么 ---------- */
    function todo(row) {
      if (row.advance) return '没有空闲亲代，暂借下普通蛋，之后归还';
      if (row.ordinary) return '补家族 · 还需 ' + row.remaining + ' 颗' + (row.weather ? ' · 形态看孵化天气' : '');
      if (row.result === 'none') return '不动亲代';
      if (!row.name) return row.why || '不动亲代';
      const {move} = row, grow = row.grow && '孵出来进化能补 ' + row.grow.slice(0, 2).join('、') + (row.grow.length > 2 ? ' 等 ' + row.grow.length + ' 种' : '');
      return [grow, move && (move.inPen ? '把' + move.name + '排到这一颗' : move.borrow ? '暂借' + move.name + '，下蛋后归还' : '换上' + (move.shiny ? '异色' : '') + move.name), row.feed && '喂靛莓果'].filter(Boolean).join('，') || '现在的亲代正好';
    }
    // 差几阶闪百的：低一阶加比克提尼也行。手里的够（row.could）就写明会不会自动换上，没开开关的告诉玩家开哪个
    function lackSay(row, lack) {
      if (!lack) return '';
      if (!row.could) return palMore(lack.need);
      const {by, name} = row.could, {on, boost} = keeper.settings, what = row.index ? '孵愿望单里的异色' : '孵闪光' + name;
      if (on && boost) return '您的 ' + by + '够，轮到时自动换到辅助位，' + what;
      return '您的 ' + by + '够，但没放在辅助位，会孵出普通的。打开' + [!on && '孵蛋托管', !boost && '「自动上闪百和比克提尼」'].filter(Boolean).join('和') + '，就会换上，' + what;
    }
    // 现在的办法闪不了、放够阶的异色百变怪才闪的，也写出来。喂果就行的，不提最麻烦的那一档
    const lackOf = row => row.result === 'yes' ? null : keeper.cells.filter(x => x.lay === row.index && x.need >= 0 && !(row.result === 'berry' && x.need >= TOP)).sort((x, y) => Number(x.kind === 'berry') - Number(y.kind === 'berry') || x.need - y.need)[0] || null;
    function drawPlan() {
      // 近的 6 颗都列出来，后面的只列能闪的
      const {plan} = keeper, rows = [...plan.slice(0, 6), ...plan.slice(6).filter(row => row.result !== 'none' || lackOf(row)).slice(0, 8)];
      if (!changed('plan', rows.map(row => [row.k, row.index, row.result, row.name, row.id, row.twin, todo(row), later(row.at), lackOf(row)?.need, lackOf(row)?.kind, !!row.could, lackSay(row, lackOf(row))]))) return;
      $('egg-plan').replaceChildren(...rows.map(row => {
        const el = make('div', 'row egg-row'), who = make('span', 'egg-who'), lack = lackOf(row), ahead = cellNo(row) - 1, need = lack && palText(lack.need);
        const [text, tone] = row.result === 'yes' ? ['会闪', 'is-sure'] : lack ? [lack.kind === 'berry' ? '必须 ' + need + '＋喂果' : need + '或喂果', 'is-berry'] : row.result === 'berry' ? ['喂果才闪', 'is-berry'] : ['不闪', ''];
        if (row.name) { who.append(row.name); window.SpiderSprite?.(who, row.id, !row.ordinary); }
        el.append(make('span', 'egg-no', ahead ? '再过 ' + ahead + ' 颗' : '下一颗'), make('small', '', later(row.at).replace(/下$/, '')), make('span', 'road-tag ' + tone, text + (row.twin ? '·双胞胎' : '')), who, make('small', 'egg-todo', [lackSay(row, lack), todo(row)].filter(Boolean).join('。')));
        return el;
      }));
    }
    function drawNurse() {
      const {settings, state, note, log} = keeper;
      keepOn.checked = settings.on;
      text('egg-keep-note', settings.on ? note || '正在看下一颗蛋' : '打开后自动放百变怪和亲代、开孵好的蛋，会闪的蛋按愿望单来下。不影响战斗。');
      for (const input of chips) input.checked = settings[input.dataset.eggSet];
      const {boost, nurse} = keeper;
      text('egg-boost-note', boost?.note || '');
      $('egg-boost-skip').hidden = !boost?.wait;
      if (nurse) { nurseOn.checked = nurse.on; text('egg-nurse-note', nurse.on ? nurse.note || '正在看培育屋。' : ''); }
      if (document.activeElement !== keepLeft) keepLeft.value = settings.keep;
      if (document.activeElement !== speedLeft) speedLeft.value = settings.speedKeep;
      drawPlan();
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
