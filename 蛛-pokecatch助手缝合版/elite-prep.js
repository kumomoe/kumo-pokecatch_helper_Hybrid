// 一键预配队：替每个还没打的神兽、团体战和精英联盟算好队伍，先列出来看，再放进它们各自的专属队伍。只换队伍，不开打
(() => {
  'use strict';
  const UNDO_KEY = 'spiderElitePrepUndo', WANT_KEY = 'spiderElitePrepWant';
  const TIERS = ['抓捕', '精英 I', '精英 II', '精英 III', '精英 IV', '精英 V', '✦ 异色'];
  const GOOD = 0.02; // 现在的队伍只差这么一点，就不换

  function setup(ctx) {
    const { send, byId, node, form, readBox, runTeam, request, regions, pct } = ctx;
    const runBtn = byId('elite-prep-run'), putBtn = byId('elite-prep-put'), undoBtn = byId('elite-prep-undo');
    const status = byId('elite-prep-status'), list = byId('elite-prep-list'), tools = byId('elite-prep-tools');
    const wants = [...document.querySelectorAll('[data-prep-want]')];
    let want = 'all', rows = [], box = null, working = false, stop = false, undo = null;

    const say = (text, tone = '') => { status.textContent = text; status.hidden = !text; status.dataset.tone = tone; };
    const setWant = value => {
      want = ['all', 'catch', 'tier'].includes(value) ? value : 'all';
      for (const button of wants) button.setAttribute('aria-pressed', String(button.dataset.prepWant === want));
    };
    for (const button of wants) button.onclick = () => { if (!working) { setWant(button.dataset.prepWant); void chrome.storage.local.set({ [WANT_KEY]: want }).catch(() => {}); } };
    const drawUndo = () => {
      const count = Object.keys(undo?.slots || {}).length;
      undoBtn.hidden = !count;
      undoBtn.textContent = '换回原来的 ' + count + ' 支队伍';
    };
    // 每个存档各记各的换回清单；刚打开时先显示最近的那一份，读到存档后换成它自己的
    let undoAll = {};
    void chrome.storage.local.get([UNDO_KEY, WANT_KEY]).then(data => {
      const saved = data[UNDO_KEY];
      undoAll = saved?.slots ? { [saved.account]: saved } : saved || {};
      undo = Object.values(undoAll).sort((a, b) => b.at - a.at)[0] || null;
      setWant(data[WANT_KEY]); drawUndo();
    }).catch(() => {});
    const useUndoOf = account => { undo = undoAll[account] || null; drawUndo(); };
    const saveUndo = value => {
      const account = (value || undo)?.account;
      if (value) undoAll[account] = value; else delete undoAll[account];
      undo = value; drawUndo();
      return chrome.storage.local.set({ [UNDO_KEY]: undoAll });
    };

    const picked = () => rows.filter(row => row.check?.checked);
    const drawPut = () => { const count = picked().length; putBtn.textContent = count ? '把 ' + count + ' 支队伍放进去（不开打）' : '先勾选要换的队伍'; putBtn.disabled = working || !count; };

    // 占用期间锁住整个模拟页，免得两件事同时算
    async function work(button, idleText, job) {
      working = true; stop = false;
      ctx.setBusy(true);
      button.textContent = '停止';
      const danger = button.classList.replace('primary', 'danger');
      const others = [...form.querySelectorAll('button,select,input')].filter(el => el !== button && !el.disabled);
      others.forEach(el => { el.disabled = true; });
      button.disabled = false;
      try { await job(); }
      catch (error) { say(error.message, 'warn'); }
      finally {
        working = false;
        ctx.setBusy(false);
        others.forEach(el => { el.disabled = false; });
        button.disabled = false;
        for (const row of rows) if (row.el.dataset.done === 'true') row.check.disabled = true;
        if (danger) button.classList.replace('danger', 'primary');
        button.textContent = idleText();
        drawPut();
        ctx.after();
      }
    }

    const optionsOf = ({ mode, zoneId, foe, tier, region }) => mode === 'league_elite' ? { mode, region, tier } : { mode, boss: zoneId + ':' + foe, tier };
    const known = target => {
      const catalog = ctx.catalog(), { mode, zoneId, foe, region } = target;
      if (mode === 'league_elite') return catalog.leagueRegions.some(item => item.key === region);
      return (mode === 'mega_raid' ? catalog.megaZoneBosses : catalog.legendBosses).some(item => item.key === zoneId + ':' + foe);
    };
    const titleOf = target => target.mode === 'league_elite' ? (regions[target.region] || target.region) + ' · 精英联盟' : target.name + (target.mode === 'mega_raid' ? ' · 团体战' : '');

    function sprites(names) {
      const line = node('span', '', 'prep-mons');
      for (const mon of names) {
        const one = node('span', '', 'prep-mon');
        one.title = (mon.shiny ? '异色 ' : '') + mon.name + ' Lv.' + mon.level;
        window.SpiderSprite?.(one, mon.id, mon.shiny);
        line.append(one);
      }
      return line;
    }
    const wasText = (row, done) => row.old == null ? (done ? '原来空着' : '还没放') : row.keep ? '' : (done ? '原来 ' : '现在 ') + pct(row.old);
    function markDone(row, done) {
      row.el.dataset.done = String(done);
      row.check.checked = false;
      row.check.disabled = done;
      row.was.textContent = wasText(row, done);
    }
    function drawRow(row) {
      const { target, el } = row, art = node('span', '', 'prep-art'), info = node('span', '', 'prep-info'), check = document.createElement('input');
      check.type = 'checkbox';
      check.setAttribute('aria-label', '换「' + titleOf(target) + '」的队伍');
      if (target.foe) window.SpiderSprite?.(art, target.foe, !!target.shiny);
      info.append(node('strong', titleOf(target)), node('small', TIERS[target.tier]));
      const side = node('span', '', 'prep-rate');
      if (row.error) side.append(node('small', row.error));
      else {
        side.append(node('b', pct(row.win)), row.was = node('small', wasText(row, false)));
        side.dataset.band = row.win >= .75 ? 'good' : row.win >= .4 ? 'mid' : 'low';
      }
      const text = row.error ? '' : row.keep ? '现在的队伍已经够好，不换'
        : row.mining ? '这支队伍有 ' + row.mining + ' 只在挖矿，领回来才能放'
        : row.old == null ? '' : [row.added.length && '换上' + row.added.join('、'), row.gone.length && '换下' + row.gone.join('、')].filter(Boolean).join('；');
      const mons = row.team ? sprites(row.team) : node('span'), under = node('small', text, 'prep-under');
      under.hidden = !text;
      check.disabled = !row.team || row.keep || !!row.mining;
      check.checked = !check.disabled && row.win > 0;
      check.onchange = drawPut;
      row.check = check;
      el.dataset.keep = String(!!row.keep);
      el.replaceChildren(check, art, info, mons, side, under);
    }

    async function evaluate(row) {
      const { target } = row, options = { ...optionsOf(target), runs: 300, keepBans: true };
      const found = await runTeam(options, box);
      if (!found.value) throw Error('没有可以用的宝可梦');
      const picks = found.value.team.map(mon => found.indices[mon.boxIndex]);
      const byUid = new Map(box.choices.map((choice, index) => [choice.key, index]));
      const now = target.team.map(uid => byUid.get(uid)).filter(index => index != null);
      // 两支队伍用同一批随机数各打 1000 场，差距才可信
      const measure = async indexes => (await request('measure', { ...options, runs: 1000, seed: 8123, strategy: ctx.strategy(), autoSwitch: box.autoSwitch,
        mons: indexes.map(index => box.mons[index]), groups: indexes.map((_, place) => place), bonus: box.bonus }));
      const best = await measure(picks), old = now.length ? await measure(now) : null;
      const monOf = index => ({ ...box.mons[index], name: box.choices[index].name });
      const label = index => (box.mons[index].shiny ? '异色' : '') + box.choices[index].name;
      const quicker = ctx.strategy() === 'fast' && old?.winRate >= .95 && best.rounds < old.rounds * .95;
      Object.assign(row, {
        win: best.winRate, old: old?.winRate ?? null, team: picks.map(monOf), slots: found.value.team.map((mon, place) => ({ index: box.origin?.[picks[place]] ?? picks[place], id: mon.id, shiny: !!mon.shiny, banKeys: [] })),
        rosterId: box.rosterId, uids: picks.map(index => box.choices[index].key), mining: picks.filter(index => box.mons[index].mining).length,
        added: picks.filter(index => !now.includes(index)).map(label), gone: now.filter(index => !picks.includes(index)).map(label)
      });
      row.keep = !!old && !quicker && old.winRate >= best.winRate - GOOD;
      if (row.keep) row.win = old.winRate, row.team = now.map(monOf);
    }

    runBtn.onclick = () => {
      if (working) { stop = true; runBtn.disabled = true; return; }
      if (ctx.busy()) { say('正在模拟或扫荡，等它结束再算。', 'warn'); return; }
      void work(runBtn, () => '算一遍', async () => {
        rows = []; list.replaceChildren(); tools.hidden = true;
        say('正在读取仓库和各处的队伍…');
        box = await readBox();
        const info = await send('mega-elite-slots');
        if (!info?.targets) throw Error(info?.error || '暂时读不到游戏里的队伍，请刷新游戏页再试。');
        const targets = info.targets.filter(target => known(target) && (want === 'all' || (want === 'catch') === !!target.fresh));
        if (!targets.length) { say(want === 'catch' ? '没有还没抓到、又有专属队伍的神兽了。' : '没有剩下要打的了。'); return; }
        const startAt = Date.now();
        for (const [index, target] of targets.entries()) {
          if (stop) break;
          say('正在算 ' + (index + 1) + ' / ' + targets.length + '：' + titleOf(target) + ' · ' + TIERS[target.tier]);
          const row = { target, account: info.account, el: node('li', '', 'prep-row') };
          try { await evaluate(row); } catch (error) { row.error = error.message; }
          rows.push(row);
          drawRow(row);
          list.append(row.el);
        }
        tools.hidden = !rows.length;
        const empty = rows.filter(row => row.check.checked && row.old == null).length, change = rows.filter(row => row.check.checked).length - empty, keep = rows.filter(row => row.keep).length;
        say((stop ? '已停止。' : '') + '算了 ' + rows.length + ' 个，用时 ' + Math.round((Date.now() - startAt) / 1000) + ' 秒：' + [empty && empty + ' 个还没放队伍', change && change + ' 个能换得更好', keep && keep + ' 个现在的队伍已经够好'].filter(Boolean).join('，') + '。还没有改动游戏里的队伍。');
      });
    };

    byId('elite-prep-all').onclick = () => { for (const { check } of rows) if (!check.disabled) check.checked = true; drawPut(); };
    byId('elite-prep-none').onclick = () => { for (const { check } of rows) check.checked = false; drawPut(); };

    putBtn.onclick = () => {
      if (working) { stop = true; putBtn.disabled = true; return; }
      if (ctx.busy()) { say('正在模拟或扫荡，等它结束再换。', 'warn'); return; }
      const chosen = picked();
      if (!chosen.length) return;
      void work(putBtn, () => '先勾选要换的队伍', async () => {
        const info = await send('mega-elite-slots');
        if (!info?.targets) throw Error(info?.error || '暂时读不到游戏里的队伍，请刷新游戏页再试。');
        if (chosen.some(row => row.account !== info.account)) throw Error('游戏账号换过了，请重新算一遍再放。');
        const nowIn = new Map(info.targets.map(target => [target.slot, target.team]));
        useUndoOf(info.account);
        let done = 0;
        const failed = [];
        for (const row of chosen) {
          if (stop) break;
          const { target } = row, { slot, mode, zoneId, region } = target;
          say('正在放进去 ' + (done + failed.length + 1) + ' / ' + chosen.length + '：' + titleOf(target));
          const before = nowIn.get(slot) || [], kept = undo?.account === info.account ? undo.slots[slot] : null;
          // 先记下原来的队伍再换；连着换几次时，记的一直是最早那支
          const first = kept && JSON.stringify(kept.after) === JSON.stringify(before) ? kept.before : before;
          await saveUndo({ account: info.account, at: Date.now(), slots: { ...(undo?.account === info.account ? undo.slots : {}), [slot]: { before: first, after: row.uids } } });
          const reply = await send('mega-elite-apply', { options: { rosterId: row.rosterId, slots: row.slots, mode: mode === 'legend_capture' ? 'legend_elite' : mode, zoneId, region, silent: true, autoBan: false } });
          if (reply?.applied) { done++; markDone(row, true); }
          else {
            const { [slot]: _, ...rest } = undo.slots;
            await saveUndo(kept ? { ...undo, slots: { ...rest, [slot]: kept } } : Object.keys(rest).length ? { ...undo, slots: rest } : null);
            failed.push(titleOf(target) + '：' + (reply?.error || '没有回应'));
            if (/快照已失效/.test(reply?.error || '')) break;
          }
          await new Promise(resolve => setTimeout(resolve, 250));
        }
        say((stop ? '已停止，' : '') + '换好了 ' + done + ' 支队伍，没有开打。' + (failed.length ? '没换成：' + failed.slice(0, 3).join('；') : ''), failed.length ? 'warn' : 'ok');
      });
    };

    undoBtn.onclick = async () => {
      if (working || ctx.busy() || !undo) return;
      undoBtn.disabled = true;
      const reply = await send('mega-elite-slots-restore', { options: undo });
      undoBtn.disabled = false;
      if (!reply?.done) { say(reply?.error || '暂时换不回去，请刷新游戏页再试。', 'warn'); return; }
      await saveUndo(null);
      for (const row of rows) if (row.el.dataset.done === 'true') markDone(row, false);
      drawPut();
      say('换回了 ' + reply.restored + ' 支队伍。' + (reply.changed ? '有 ' + reply.changed + ' 支您后来自己改过，没有动。' : ''), 'ok');
    };

    // 糖果工厂、方块首领、阿尔宙斯没有「现在的队伍胜率多少」可比，直接换成算出来的那支
    const plainOf = mode => {
      const { candy, bloc } = ctx.daily();
      return mode === 'candy' ? { mode, candyType: candy?.type || '', candyDay: candy?.day || '', candyMaxDex: candy?.maxDex || 0 }
        : mode === 'bloc' ? { mode, blocBossId: bloc?.boss || 0, blocTaste: bloc?.taste || '' } : mode === 'world_boss' ? { mode, runs: 300 } : null;
    };
    async function putPlain(options) {
      // 按每只现在实际的禁招来算，算出来的就是上场时的样子
      const found = await runTeam({ ...options, keepBans: true }, box, { useExclusions: options.mode === 'world_boss' });
      if (!found.value?.team?.length) return { error: '没有可以用的宝可梦' };
      const slots = found.value.team.map(mon => ({ index: box.origin[found.indices[mon.boxIndex]], id: mon.id, shiny: !!mon.shiny, banKeys: [] }));
      const reply = await send('mega-elite-apply', { options: { rosterId: box.rosterId, slots, mode: options.mode, silent: true, autoBan: false } });
      return reply?.applied ? { applied: true, count: slots.length } : { error: reply?.error || '没有回应' };
    }
    // 战斗任务要打某一档时来问：算出最合适的队伍直接放进去。已经够好就不换。正在挖矿的不算在内
    window.SpiderElitePrep.auto = async target => {
      for (let i = 0; i < 40 && (working || ctx.busy()); i++) await new Promise(resolve => setTimeout(resolve, 500));
      if (working || ctx.busy()) return { error: '面板正忙' };
      ctx.setBusy(true);
      try {
        await ctx.ready();
        const whole = await readBox(), free = whole.mons.map((_, index) => index).filter(index => !whole.mons[index].mining);
        box = { ...whole, mons: free.map(index => whole.mons[index]), choices: free.map(index => whole.choices[index]), origin: free };
        const plain = plainOf(target.mode);
        if (plain) return await putPlain(plain);
        if (!known(target)) return { error: '模拟里还没有这个首领' };
        const slot = 'zone:' + target.zoneId, info = await send('mega-elite-slots'), row = { target: { ...target, team: info?.targets?.find(item => item.slot === slot)?.team || [] } };
        await evaluate(row);
        if (target.mode === 'mega_raid') {
          const options = {...optionsOf(target), runs:300, keepBans:true};
          const lend = ctx.lendTargetOf(options);
          if (lend) {
            // 沿用扫荡的可用范围、胜率门槛和真正在借的好友；重新读仓库后旧的序号失效。
            const scope = {mode:target.mode, zoneId:target.zoneId};
            const own = await runTeam(options, await readBox(scope));
            const result = await ctx.considerLent(own, options, lend, {sweepTarget:scope});
            const slots = result.value?.team.map(mon=>({index:result.indices[mon.boxIndex],id:mon.id,shiny:!!mon.shiny,banKeys:[]}));
            if (slots?.some(slot=>result.box.mons[slot.index]?.lent) && result.winRate > row.win) {
              const reply = await send('mega-elite-apply', {options:{rosterId:result.box.rosterId, slots, lent:true, mode:target.mode,zoneId:target.zoneId,silent:true,autoBan:false}});
              if (reply?.applied) return {win:result.winRate,applied:true,borrowed:true};
            }
            if (!row.keep && row.win) {
              const fresh = await readBox(), indexes = new Map(fresh.choices.map((choice,index)=>[choice.key,index]));
              row.rosterId = fresh.rosterId;
              row.slots.forEach((slot,i)=>{slot.index=indexes.get(row.uids[i]);});
            }
          }
        }
        if (row.keep || !row.win) return { win: row.win, kept: !!row.keep };
        const reply = await send('mega-elite-apply', { options: { rosterId: row.rosterId, slots: row.slots, mode: target.mode, zoneId: target.zoneId, silent: true, autoBan: false } });
        return reply?.applied ? { win: row.win, applied: true } : { win: row.win, error: reply?.error || '没有回应' };
      } finally { ctx.setBusy(false); ctx.after(); }
    };

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.spiderStopAllTasksAt?.newValue && working) stop = true;
    });
  }

  window.SpiderElitePrep = { setup };
})();
