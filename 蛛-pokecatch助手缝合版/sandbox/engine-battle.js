/* PokeCatch小助手 —— 对战计算：道馆 / 联盟 / 传说区域 / 游走传说 / 精英。
 *
 * 全部建立在游戏自己的冒险引擎上：在存档的副本里用游戏的函数搭好场景
 * （buildChapter / startZone / startLeague），再一步步调用 Adventure.step()，读它发出的事件判胜负。
 * 这里没有重写任何战斗规则，所以游戏改了数值或机制，结果自动跟着变。
 * 选队用的是游戏「一键优化」背后的两个函数（counterParts / counterTeam），再用实战重放来比较。
 *
 * 和 engine-core.js 一样，同时用于扩展的沙盒页和 tools/ 下的 Node 脚本。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.PCCBattle = factory(); root.PCCBattleFactory = factory; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function createBattles(booted) {
    const ns = booted.ns, G = ns.Game, A = ns.Adventure, S = ns.STORY, C = ns.CONFIG, LZ = ns.LegendZones;
    const t = typeof ns._t === 'function' ? ns._t : (x) => x;
    const safe = (fn, fallback) => { try { const v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; } };
    const name = (id) => (G.DEX[id] ? G.DEX[id].name : '#' + id);
    const brief = (m) => ({ uid: m.uid, id: m.id, level: m.level, rank: G.rankOf(m), shiny: !!m.shiny });
    const stepMs = () => C.ACTION_MS / Math.max(1, safe(() => A.speed(), 1));
    let snapshot = null;      // 当前存档的 JSON 文本；每次尝试都从它还原一份全新的副本

    /* 每次载入存档后调用 */
    function reset(snap) { snapshot = typeof snap === 'string' ? snap : JSON.stringify(G.S); for (const k of Object.keys(memo)) memo[k].clear(); }
    const need = () => { if (!snapshot) reset(); return snapshot; };

    /* 只在副本里：临时把「什么时候能打」的限制放开（夜间限定、月相、每周一档……），
     * 这样现在没开放的区域也能算。需要游戏副本没有被封存（engine-core 启动时处理）。 */
    function withOpen(what, fn) {
      const saved = {};
      const set = (key, value) => {
        if (!LZ || typeof LZ[key] !== 'function') return;
        saved[key] = LZ[key];
        try { LZ[key] = value; } catch (e) { /* 被封存了：保持原样 */ }
        if (LZ[key] !== value) delete saved[key];
      };
      if (what === 'zone') {set('state', () => 'open');set('over',()=>false);}
      if (what === 'elite') { set('eliteOpen', () => true); set('eliteCan', () => true); set('shut', () => false); }
      if (what === 'league') { set('leagueOpen', () => true); set('leagueCan', () => true); }
      try { return fn(); } finally { for (const key of Object.keys(saved)) { try { LZ[key] = saved[key]; } catch (e) { /* ignore */ } } }
    }

    /* 路上要玩家回答的东西（礼物二选一等）：选第一项；答不了的直接跳过这个节点 */
    function resolvePending(adv) {
      const p = adv.pending;
      if (p.type === 'gift' && p.gift) {
        const first = (p.gift.items || p.gift.choices || [])[0];
        if (first != null) safe(() => A.chooseGift(first));
      }
      if (adv.pending === p) { adv.pending = null; adv.node++; }
    }

    /* 带种子的随机数（mulberry32）。比较两支队伍时第 i 次重放都用同一个种子：
     * 运气相同，差别只来自队伍本身，同样的次数比较起来稳得多。 */
    const seeded = booted.seeded || function (seed) {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    /* 重放加速（spec.fast !== false 时；结果和不加速逐字节相同，只是快）：
     * · 游戏按 uid 找宝可梦是对整个箱子线性扫（find / some 找到就停）：副本里把这次要用的队员挪到 mons 最前面，一只不删
     *   （路上的捕捉判断要看本地区有没有这种、同一进化链有几只，删了会变结果）；
     * · 每次加经验游戏都把所有地区的等级上限重算一遍：capOf / aceOf 按章节、levelCap 按进度 + 徽章记下来，只在重放期间用。 */
    let replaying = false;
    const memo = { cap: new Map(), ace: new Map(), lc: new Map() };
    (function memoStory() {
      const wrap = (key, table, keyOf) => {
        const orig = S && S[key];
        if (typeof orig !== 'function') return;
        const fn = function (x) {
          if (!replaying) return orig.apply(this, arguments);
          const k = keyOf(x);
          if (!table.has(k)) table.set(k, orig.apply(this, arguments));
          return table.get(k);
        };
        try { S[key] = fn; } catch (e) { /* 被封存了：保持原样 */ }
      };
      wrap('capOf', memo.cap, (ch) => ch);
      wrap('aceOf', memo.ace, (ch) => ch);
      wrap('levelCap', memo.lc, (adv) => (adv ? (adv.unlocked || 0) + '|' + (adv.badges || []).join(',') : ''));
    })();
    const frontTeam = (state, spec) => {
      if (!Array.isArray(state.mons)) return;
      const want = new Set((spec.team || []).concat(state.team || []));
      if (state.eventTeams) for (const k of Object.keys(state.eventTeams)) if (Array.isArray(state.eventTeams[k])) state.eventTeams[k].forEach((u) => want.add(u));
      const head = [], rest = [];
      for (const m of state.mons) (m && want.has(m.uid) ? head : rest).push(m);
      state.mons = head.concat(rest);
    };

    /* 一次尝试：还原副本 → setup() 搭场景 → 逐步推进，judge(事件) 给出结果就结束。
     * spec.seed：这次重放用的种子（游戏的随机全部来自 Math.random；副本有自己的 Math，只在这次同步计算期间换掉来源）；
     * 结果里的 used 记下我方每只用了哪些招式、各几次（给「禁用招式」找候选）。 */
    function attempt(setup, judge, maxSteps, spec) {
      // spec.snap：一次找最强队伍开始时的存档文本。中途引擎载入了新存档也不混用，前后比较才公平
      const state = JSON.parse((spec && spec.snap) || need());
      const fast = !spec || spec.fast !== false;
      if (fast) frontTeam(state, spec || {});
      const setRandom = booted.env && booted.env.setRandom;
      if (setRandom && spec && spec.seed != null) setRandom(seeded(spec.seed));
      replaying = fast;
      try {
        return G.sandbox(state, () => {
          if(spec.eliteChanges?.length&&!applyForms(spec,spec.eliteChanges))throw Error('换石条件已变化，请重新计算。');
          const ready = setup();
          if (ready === false) return { win: false, where: 'unavailable', steps: 0, prog: 0 };
          const adv = G.S.adv, used = {}, meterDmg = {}, hitDmg = {}, hitCnt = {};
          for (let steps = 1; steps <= maxSteps; steps++) {
            if (adv.pending) resolvePending(adv);
            const events = spec.kind==='zone'&&typeof A.tick==='function'?A.tick():A.step();
            for (const e of events) {
              if (e.type === 'attack' && e.side === 'ally' && e.uid) {
                if (e.move) { const u = used[e.uid] || (used[e.uid] = {}); u[e.move.key] = (u[e.move.key] || 0) + 1; }
                hitCnt[e.uid] = (hitCnt[e.uid] || 0) + 1;
                const d = typeof e.dmg === 'number' ? e.dmg : typeof e.damage === 'number' ? e.damage : 0;
                if (d > 0) hitDmg[e.uid] = (hitDmg[e.uid] || 0) + d;
              } else if (e.type === 'meter' && Array.isArray(e.rows)) {
                for (const row of e.rows) {
                  if (row && row.uid) meterDmg[row.uid] = (meterDmg[row.uid] || 0) + (row.dealt || 0);
                }
              }
              const r = judge(e, adv);
              if (r) {
                r.steps = steps;
                r.ms = Math.round(steps * stepMs());
                r.used = used;
                r.contrib = Object.keys(meterDmg).length ? meterDmg : Object.keys(hitDmg).length ? hitDmg : hitCnt;
                if (r.win) r.prog = 1;
                return r;
              }
            }
          }
          return { win: false, where: 'timeout', steps: maxSteps, used, contrib: Object.keys(meterDmg).length ? meterDmg : Object.keys(hitDmg).length ? hitDmg : hitCnt, prog: 0 };
        });
      } finally { replaying = false; if (setRandom) setRandom(null); }
    }
    /* 副本里按 spec.bans（uid → 完整的禁用列表）设好禁用招式；没写到的保持存档里的样子 */
    function applyBans(spec) {
      if (!spec.bans) return;
      for (const uid of Object.keys(spec.bans)) {
        const m = G.getMon(uid), list = spec.bans[uid];
        if (m) m.ban = list && list.length ? list.slice() : undefined;
      }
    }

    /* 在副本里换队伍、抬等级 */
    function useTeam(key, uids) {
      if (uids && uids.length) {
        if (key) (G.S.eventTeams = G.S.eventTeams || {})[key] = uids.slice();
        else G.S.team = uids.slice();
      }
      G.S.road = null;      // 让「正在路上的队伍」重新取自上面这支
    }
    function raise(uids, target) {
      if (!(target > 0)) return;
      for (const uid of uids) {
        const m = G.getMon(uid);
        if (m && m.level < target) Object.assign(m, { level: Math.min(C.MAX_LEVEL, target), xp: 0, hp: null });
      }
    }
    const clearRuns = (adv) => Object.assign(adv, { loops: [], event: null, zone: null, league: null, tower: null, battle: null, pending: null });
    /* 某个专属编队（'zone:150'、'league:kanto'）。只读存档里的字段：
     * 游戏自己的 Game.eventTeam() 在没有这支队伍时会顺手建一个空的，会改动存档。 */
    const savedTeam = (key) => {
      const list = G.S.eventTeams && G.S.eventTeams[key];
      return Array.isArray(list) ? list.filter((u) => G.getMon(u)) : [];
    };
    const plannedTeam = (key) => {
      const own = key ? savedTeam(key) : [];
      return own.length ? own : (G.S.team || []).slice();
    };
    /* 等级假设：'now' 当前；'cap' 抬到这一章的等级上限；'cap-3' 上限减 3；数字 = 指定等级 */
    const targetLevel = (levels, cap) => (levels === 'cap' ? cap : levels === 'cap-3' ? cap - 3 : +levels > 0 ? +levels : 0);

    /* ---------- 各种挑战 ---------- */
    /* 输掉时走到了哪一段（0–1），胜率打平时用它分高下 */
    const PHASE = { route: 0, trainers: 0.4, leader: 0.7 };
    /* 整章：从章首走到打赢这一章的馆主（游戏里一旦全灭就回到章首重来，所以要算整章） */
    function chapterRun(spec) {
      const ch = spec.chapter;
      let phase = 'route', leader = '';
      return attempt(() => {
        const adv = G.S.adv;
        clearRuns(adv);
        const team = spec.team || plannedTeam(null);
        useTeam(null, team);
        raise(team, targetLevel(spec.levels, S.capOf(ch)));
        applyBans(spec);
        if (spec.noBuffs) G.S.buffs = {};
        A.buildChapter(ch, true);
        G.healTeam();
      }, (e) => {
        if (e.type === 'battleStart') {
          if (e.kind === 'gym') { phase = 'leader'; leader = e.trainer; }
          else if (e.node && e.node.gymTrainer) phase = 'trainers';
          else if (phase !== 'route') phase = 'route';
        } else if (e.type === 'chapterEnd' && e.chapter === ch) return { win: true };
        else if (e.type === 'defeat' || e.type === 'noTeam') return { win: false, where: phase, leader, prog: PHASE[phase] || 0 };
        // 已经打败过的馆主：输了也放行。按「没打赢」算
        else if (e.type === 'skip') return { win: false, where: 'leader', leader, passed: true, prog: PHASE.leader };
        return null;
      }, 3000, spec);
    }

    /* 联盟：一口气打完整个联盟（输一场就回到第一位） */
    function leagueRun(spec) {
      const chapters = spec.chapters;
      const last = chapters[chapters.length - 1];
      let member = 0, phase = 'trainers', leader = '';
      return attempt(() => {
        const adv = G.S.adv;
        clearRuns(adv);
        const team = spec.team || plannedTeam(null);
        useTeam(null, team);
        raise(team, targetLevel(spec.levels, S.capOf(last)));
        applyBans(spec);
        if (spec.noBuffs) G.S.buffs = {};
        A.buildChapter(chapters[0], true);
        G.healTeam();
      }, (e) => {
        if (e.type === 'battleStart') { phase = e.kind === 'gym' ? 'leader' : 'trainers'; if (e.kind === 'gym') leader = e.trainer; }
        else if (e.type === 'chapterEnd') { member++; if (e.chapter === last) return { win: true, member }; }
        else if (e.type === 'defeat' || e.type === 'noTeam' || e.type === 'skip') return { win: false, where: phase, member, leader, prog: member / chapters.length };
        return null;
      }, 6000, spec);
    }

    /* 传说区域（tier 为精英档位时是精英战）：一次进入 = 路上的野生 + Boss；赢了再看捕获 */
    function zoneRun(spec) {
      const id = spec.id, tier = spec.tier || 0;
      let phase = 'wild', cap = null, caught = false, dealt = null, open = null;
      const special=!!(LZ.get(id)?.mega||LZ.get(id)?.wb);
      // 结算面板的 dealt 已包含灼伤和中毒。按同一张面板判定本次挑战，不能算入重开后的战斗。
      let met=null;
      const result=withOpen(tier ? 'elite' : 'zone', () => attempt(() => {
        const adv = G.S.adv;
        clearRuns(adv);
        // 仅在独立战斗副本中构造所选阶段，不改变实际档案和开放状态。
        if(tier&&LZ.get(id)?.mega&&ns.MegaRaid?.capDone){
          const stage=tier===7?0:tier===6?5:tier-1;
          (G.S.elite||={})[id]={t:stage,mc:{caught:tier!==7},cx:{caught:false}};
        }
        const key = 'zone:' + id;
        const team = spec.team || plannedTeam(key);
        useTeam(key, team);
        raise(team, targetLevel(spec.levels, C.MAX_LEVEL));
        applyBans(spec);
        if (spec.noBuffs) G.S.buffs = {};
        return A.startZone(id, tier || undefined);
      }, (e, adv) => {
        if (e.type === 'battleStart' && e.kind === 'static') {
          phase='boss';
          if(special){
            const z=adv.zone,f=adv.battle,m=f?.enemies?.[0],party=G.S.road||G.activeTeam();
            const level=z?.mcap?7:z?.chroma?6:z?.elite||0;
            if(!m||z?.id!==id||f.zone!==id||level!==tier||m.id!==id)
              throw Error('模拟首领或阶段与所选挑战不一致，已停止统计。');
            if(spec.team?.length&&(party.length!==spec.team.length||party.some((u,i)=>u!==spec.team[i])))
              throw Error('实际出场名单与所选队伍不同，请检查地下派遣、寄养或精英限制。');
            open={id,tier,level:m.level,hp:G.maxHp(m),power:f.power,mult:m.hpMult,weather:adv.nodes?.[adv.node]?.weather||'',
              party:party.map(uid=>{const x=G.getMon(uid);return [uid,x.id,x.level,G.rankOf(x),!!x.shiny,x.taste||null,x.ban||[]];})};
          }
        }
        else if (e.type === 'capture' && phase === 'boss') { cap = e.prob; caught = !!e.success; }
        else if (e.type === 'meter' && phase === 'boss' && e.bossHp > 0) {
          dealt=Math.min(1,e.rows.reduce((n,r)=>n+(r.dealt||0),0)/e.bossHp);
          if(special){
            if(e.zone!==id||e.boss!==id||!open||open.hp!==e.bossHp)throw Error('战斗结算与开局不一致。');
            met=e.won;
            if(met===false)return {win:false,where:'boss',dealt,prog:dealt};
          }
        }
        else if (e.type === 'eliteWin') return { win: true, dealt: 1 };
        else if (e.type === 'victory' && phase === 'boss') return { win: true, cap, caught, dealt: 1 };
        else if (e.type === 'defeat' || e.type === 'noTeam') return { win: false, where: phase, dealt, prog: dealt || 0 };
        // Boss 战拖到僵局、或区域在途中关闭
        else if (e.type === 'zoneLoop' || e.type === 'zoneDone' || e.type === 'zoneOver' || e.type === 'zoneShut' || e.type === 'eliteDone') return { win: false, where: phase, dealt, prog: dealt || 0 };
        else if (e.type === 'riddle' || e.type === 'riddleWait') return { win: false, where: 'unavailable' };
        return null;
      }, 1500, spec));
      if(open){
        if(typeof met==='boolean'&&met!==result.win)throw Error('游戏结算与重放胜负不一致。');
        if(dealt!==null)result.dealt=dealt; // 首领失血和游戏计入队伍的输出有时不同
        result.open77=open;
      }
      return result;
    }

    /* 精英联盟：四天王 + 冠军连战 */
    function eliteLeagueRun(spec) {
      let member = 0, leader = '';
      const total = Math.max(1, safe(() => S.chaptersOf(spec.region).filter((i) => S.CHAPTERS[i].league).length, 5));
      return withOpen('league', () => attempt(() => {
        const adv = G.S.adv;
        clearRuns(adv);
        const key = 'league:' + spec.region;
        const team = spec.team || plannedTeam(key);
        useTeam(key, team);
        raise(team, targetLevel(spec.levels, C.MAX_LEVEL));
        applyBans(spec);
        if (spec.noBuffs) G.S.buffs = {};
        return A.startLeague(spec.region, spec.tier);
      }, (e) => {
        if (e.type === 'battleStart' && e.kind === 'gym') leader = e.trainer || '';
        else if (e.type === 'victory' && e.kind === 'gym') member++;
        else if (e.type === 'leagueEliteDone') return { win: true, member };
        else if (e.type === 'defeat' || e.type === 'noTeam') return { win: false, where: 'leader', member, leader, prog: member / total };
        return null;
      }, 3000, spec));
    }

    /* 游走传说：游戏在它所在那一章的某一场野生遭遇里换成它（Lv = Roaming.level()），用冒险队伍打。
     * 从章首走起，路上的野生、训练家照常打（血不回满），遇到它打赢了再按游戏的捕获率掷一次。
     * 副本里把它钉在 spec.ch 这一章、待一小时，buildChapter 才会把它放进路线。 */
    function roamRun(spec) {
      const id = spec.id;
      let phase = 'route', cap = null, caught = false, dealt = null;
      return attempt(() => {
        const adv = G.S.adv;
        clearRuns(adv);
        const team = spec.team || plannedTeam(null);
        useTeam(null, team);
        applyBans(spec);
        if (spec.noBuffs) G.S.buffs = {};
        const roam = G.S.roam || (G.S.roam = { at: {}, caught: [] });
        roam.at = roam.at || {};
        roam.caught = (roam.caught || []).filter((x) => x !== id);
        for (const k of Object.keys(roam.at)) if (roam.at[k] && roam.at[k].ch === spec.ch) delete roam.at[k];
        roam.at[id] = { ch: spec.ch, until: safe(() => G.time(), Date.now()) + 3600000 };
        if (!safe(() => ns.Roaming.free(id), false)) return false;
        A.buildChapter(spec.ch, true);
        G.healTeam();
        if (!(adv.nodes || []).some((n) => n && n.roamer === id)) return false;
      }, (e) => {
        if (e.type === 'battleStart' && ((e.enemy && e.enemy.id === id) || (e.node && e.node.roamer === id))) phase = 'boss';
        else if (e.type === 'capture' && phase === 'boss') { cap = e.prob; caught = !!e.success; }
        else if (e.type === 'meter' && phase === 'boss' && e.bossHp > 0) dealt = Math.min(1, e.rows.reduce((n, r) => n + (r.dealt || 0), 0) / e.bossHp);
        else if (e.type === 'victory' && phase === 'boss') return { win: true, cap, caught, dealt: 1 };
        else if (e.type === 'defeat' || e.type === 'noTeam') return { win: false, where: phase === 'boss' ? 'boss' : 'route', dealt, prog: phase === 'boss' ? 0.3 + 0.7 * (dealt || 0) : 0 };
        else if (e.type === 'chapterEnd') return { win: false, where: phase === 'boss' ? 'boss' : 'unavailable', prog: 0 };
        return null;
      }, 3000, spec);
    }

    function runOnce(spec) {
      if (spec.kind === 'chapter') return chapterRun(spec);
      if (spec.kind === 'league') return leagueRun(spec);
      if (spec.kind === 'zone') return zoneRun(spec);
      if (spec.kind === 'roam') return roamRun(spec);
      if (spec.kind === 'eliteLeague') return eliteLeagueRun(spec);
      throw new Error('不认识的挑战类型：' + spec.kind);
    }

    /* 把多次尝试汇总成胜率等 */
    function summarize(runs) {
      const n = runs.length, wins = runs.filter((r) => r.win);
      const where = {};
      runs.forEach((r) => { if (!r.win) where[r.where || '?'] = (where[r.where || '?'] || 0) + 1; });
      const caps = wins.map((r) => r.cap).filter((x) => typeof x === 'number');
      const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
      const members = runs.map((r) => r.member).filter((x) => typeof x === 'number');
      const dealt = runs.map((r) => r.dealt).filter((x) => typeof x === 'number');
      const out = { n, wins: wins.length, win: n ? wins.length / n : 0, where, ms: avg(runs.map((r) => r.ms || 0)), winMs: avg(wins.map((r) => r.ms || 0)) };
      // 最短一场：全部重放里单场耗时的最小值；msN = 带耗时的重放有几次（没走起来的、超时的没有耗时）
      const timed = runs.map((r) => r.ms).filter((x) => typeof x === 'number' && x > 0);
      out.minMs = timed.length ? Math.min.apply(null, timed) : null;
      out.msN = timed.length;
      out.prog = avg(runs.map((r) => (r.win ? 1 : r.prog || 0))) || 0;
      if (n) { const z = 1.96, p = out.win, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d; out.lo = Math.max(0, c - h); out.hi = Math.min(1, c + h); }
      if (caps.length) out.cap = avg(caps);
      if (members.length) out.member = avg(members);
      if (dealt.length) out.dealt = avg(dealt);
      const opening=runs.find(r=>r.open77)?.open77;
      if(opening){
        out.open77=opening;
        const losses=runs.filter(r=>!r.win&&Number.isFinite(r.dealt)).map(r=>r.dealt).sort((a,b)=>a-b);
        if(losses.length)out.loss77={n:losses.length,mean:avg(losses),median:avg([losses[(losses.length-1)>>1],losses[losses.length>>1]])};
      }
      const leaders = {};
      runs.forEach((r) => { if (!r.win && r.where === 'leader' && r.leader) leaders[r.leader] = (leaders[r.leader] || 0) + 1; });
      if (Object.keys(leaders).length) out.leaders = Object.fromEntries(Object.entries(leaders).map(([k, v]) => [t(k), v]));
      return out;
    }

    /* ---------- 选队 ---------- */
    const TEAM = () => C.TEAM_SIZE;
    function foesOf(spec) {
      if (spec.kind === 'zone') {
        const z = LZ.get(spec.id);
        const foe = spec.tier ? safe(() => LZ.eliteFoe(z), spec.id) : safe(() => LZ.foe(z), spec.id);
        return [Object.assign({ id: foe, level: spec.tier ? C.MAX_LEVEL : z.level, boss: true }, spec.tier ? { rank: spec.tier===7?1:Math.min(5,spec.tier), elite: spec.tier===7?1:Math.min(5,spec.tier) } : {})];
      }
      if (spec.kind === 'roam') return [{ id: spec.id, level: safe(() => ns.Roaming.level(), C.MAX_LEVEL), boss: false }];
      const chapters = spec.kind === 'chapter' ? [spec.chapter] : spec.kind === 'league' ? spec.chapters : safe(() => S.chaptersOf(spec.region).filter((i) => S.CHAPTERS[i].league), []);
      const foes = [];
      for (const ch of chapters) {
        for (const step of S.CHAPTERS[ch].steps) {
          if (step.kind !== 'gym' || !step.team) continue;
          const team = spec.kind === 'eliteLeague' ? step.team.map(([id]) => [id, C.MAX_LEVEL]) : safe(() => S.gymTeam(ch, step), step.team);
          for (const [id, level] of team) foes.push(Object.assign({ id, level, boss: false }, spec.kind === 'eliteLeague' ? { rank: spec.tier } : {}));
        }
      }
      return foes;
    }
    /* 这只宝可梦能不能参加这种挑战（游戏的 Game.can：区域限制、地区限制、在培育屋 / 探险中…） */
    function usableFor(spec, m) {
      if (spec.kind === 'zone') return !safe(() => G.can(m, 'zone', spec.id), null);
      if (spec.kind === 'eliteLeague') return !safe(() => G.can(m, 'region', spec.region), null);
      return !safe(() => G.can(m), null);
    }
    /* 游戏「一键优化」的做法：每只宝可梦对这些对手的克制值 → 逐位贪心凑成一队。
     * only：只在这几只里挑（玩家的预选）；凑不满一队就照常从全部里补 */
    function optimizer(spec, exclude, only) {
      // 轮换形态查询可能给当前存档补写本周标记。只在临时副本内查询对手。
      const foes = spec.kind==='zone'?G.sandbox(JSON.parse(need()),()=>foesOf(spec)):foesOf(spec);
      if (!foes.length) return { team: [], ranked: [] };
      const skip = new Set(exclude || []);
      const elite = spec.kind === 'zone' && spec.tier;
      const oneEach = elite || spec.kind === 'eliteLeague';
      const capLevel = spec.kind === 'zone' || spec.kind === 'roam' ? undefined : C.MAX_LEVEL;
      const inPool = only && only.length ? new Set(only) : null;
      const usable = (m) => !skip.has(m.uid) && (!inPool || inPool.has(m.uid)) && usableFor(spec, m);
      let cands = [];
      for (const m of G.allMons()) {
        if (!usable(m)) continue;
        const sum = { value: 0, dot: 0, para: 0 };
        for (const foe of foes) {
          const p = safe(() => (capLevel ? A.counterParts(m, foe, capLevel) : A.counterParts(m, foe)), null);
          if (p) { sum.value += p.value / foes.length; sum.dot += p.dot / foes.length; sum.para += p.para / foes.length; }
        }
        cands.push({ m, p: sum });
      }
      cands.sort((a, b) => b.p.value - a.p.value);
      const seen = new Set();
      const keyOf = oneEach ? G.speciesOf : G.beingOf;
      cands = cands.filter((c) => { const k = safe(() => keyOf(c.m), null); return !k || (!seen.has(k) && !!seen.add(k)); });
      let team = [], pool = cands;
      for (let i = 0; i < 4; i++) {
        const pick = A.counterTeam(pool.map((c) => ({ uid: c.m.uid, value: c.p.value, dot: c.p.dot, para: c.p.para, legend: G.isLegend(c.m.id) })), TEAM(), oneEach ? C.ELITE.LEGENDS : Infinity);
        const mons = pick.map((uid) => G.getMon(uid));
        const clash = mons.find((x, q) => mons.slice(0, q).some((o) => G.teamApart(x, o)));
        if (!clash) { team = pick; break; }
        pool = pool.filter((c) => c.m.uid !== clash.uid);
      }
      const topDot = cands.filter((c) => c.p.dot > 0).sort((a, b) => b.p.dot - a.p.dot).slice(0, 3).map((c) => c.m.uid);
      const topPara = cands.filter((c) => c.p.para > 0).sort((a, b) => b.p.para - a.p.para).slice(0, 3).map((c) => c.m.uid);
      const specialists = topDot.concat(topPara).filter((u, i, l) => l.indexOf(u) === i);
      return { team, ranked: cands.slice(0, 16).map((c) => Object.assign(brief(c.m), { value: c.p.value })), bench: cands.slice(0, 24).map((c) => c.m.uid), specialists, values: new Map(cands.map((c) => [c.m.uid, c.p.value])) };
    }
    /* 针对某个具体卡点馆主/天王计算前 K 只对策宝可梦（失败驱动选人用） */
    function countersForLeader(spec, leaderKey, limit) {
      if (!leaderKey) return [];
      const chapters = spec.kind === 'chapter' ? [spec.chapter] : spec.kind === 'league' ? spec.chapters : spec.kind === 'eliteLeague' ? safe(() => S.chaptersOf(spec.region).filter((i) => S.CHAPTERS[i].league), []) : [];
      const foes = [];
      for (const ch of chapters) {
        for (const step of S.CHAPTERS[ch].steps) {
          if (step.kind !== 'gym' || !step.team || step.leader !== leaderKey) continue;
          const team = spec.kind === 'eliteLeague' ? step.team.map(([id]) => [id, C.MAX_LEVEL]) : safe(() => S.gymTeam(ch, step), step.team);
          for (const [id, level] of team) foes.push(Object.assign({ id, level, boss: false }, spec.kind === 'eliteLeague' ? { rank: spec.tier } : {}));
        }
      }
      if (!foes.length) return [];
      const elite = spec.kind === 'zone' && spec.tier;
      const oneEach = elite || spec.kind === 'eliteLeague';
      const keyOf = oneEach ? G.speciesOf : G.beingOf;
      const cands = [];
      for (const m of G.allMons()) {
        if (!usableFor(spec, m)) continue;
        let v = 0;
        for (const foe of foes) {
          const p = safe(() => A.counterParts(m, foe, C.MAX_LEVEL), null);
          if (p) v += p.value / foes.length;
        }
        cands.push({ m, v });
      }
      cands.sort((a, b) => b.v - a.v);
      const seen = new Set(), out = [];
      for (const c of cands) {
        const k = safe(() => keyOf(c.m), null);
        if (k && seen.has(k)) continue;
        if (k) seen.add(k);
        out.push(c.m.uid);
        if (out.length >= (limit || 4)) break;
      }
      return out;
    }
    /* 这支队伍在这种挑战里合不合规（同种、互斥、精英里的传说上限） */
    function legalTeam(spec, uids) {
      if(!Array.isArray(uids)||!uids.length||uids.length>TEAM()||new Set(uids).size!==uids.length)return false;
      const mons = uids.map((u) => G.getMon(u)).filter(Boolean);
      if (mons.length !== uids.length || mons.some(m=>!usableFor(spec,m))) return false;
      const oneEach = (spec.kind === 'zone' && spec.tier) || spec.kind === 'eliteLeague';
      const keyOf = oneEach ? G.speciesOf : G.beingOf;
      const keys = mons.map((m) => safe(() => keyOf(m), m.uid));
      if (new Set(keys).size !== keys.length) return false;
      if (mons.some((x, i) => mons.slice(0, i).some((o) => G.teamApart(x, o)))) return false;
      if(oneEach && G.eliteTeam(uids.slice()).length!==uids.length)return false;
      return true;
    }

    // 用每名对手的克制分布提名几种合法方案，再交给已有的成对复测。避免单个免疫对手占满候选。
    function eliteDrafts(spec,only){
      if(!((spec.kind==='zone'&&spec.tier)||spec.kind==='eliteLeague'))return [];
      const pool=only?.length?new Set(only):null,foes=G.sandbox(JSON.parse(need()),()=>foesOf(spec));
      if(!foes.length)return [];
      const choices=G.allMons().filter(m=>(!pool||pool.has(m.uid))&&usableFor(spec,m)).map(m=>{
        const st=G.statsOf(m,true), attack=Math.max(st.atk,st.spa);
        const strength=Math.sqrt(Math.max(1,st.hp)*Math.sqrt(st.def*st.spd))*attack;
        const against=foes.map(f=>{
          const hit=A.counterParts(m,f,spec.kind==='eliteLeague'?C.MAX_LEVEL:f.level);
          return Math.log1p(Math.max(0,hit.value)+Math.max(0,hit.dot||0)*.6);
        });
        return {m,strength,against,avg:against.reduce((v,z)=>v+z,0)/foes.length};
      });
      if(!choices.length)return [];
      const drafts=[],push=(values)=>{
        const group=[];
        for(const x of values){
          if(legalTeam(spec,[...group,x.m.uid]))group.push(x.m.uid);
          if(group.length===TEAM())break;
        }
        if(group.length&&!drafts.some(t=>t.join()===group.join()))drafts.push(group);
      };
      push(choices.slice().sort((x,y)=>y.strength-x.strength));
      push(choices.slice().sort((x,y)=>y.avg-x.avg));
      push(choices.slice().sort((x,y)=>(y.avg+.5*Math.log(y.strength))-(x.avg+.5*Math.log(x.strength))));
      if(foes.length===1){
        // 单体挑战再试一组按档位压缩超星加成的候选。保留真实星级和状态专长两条初选线。
        const f=foes[0],types=G.DEX[f.id].types;
        const reduced=choices.map(x=>{
          const rank=G.rankOf(x.m),over=Math.max(0,rank-(spec.kind==="zone"&&spec.tier===7?1:spec.kind==="zone"&&spec.tier===6?5:spec.tier))*(1-C.ELITE.OVER);
          const m=over>0?{...x.m,statMult:(x.m.statMult||1)*Math.pow(C.UNDERGROUND.RANK_STAT,-over)}:x.m;
          const part=A.counterParts(m,f),mv=G.bestMoveAgainst(m,types),st=G.statsOf(m,true);
          const eff=types.reduce((q,k)=>q*(ns.TYPE_CHART?.[mv.type]?.[k]??1),1);
          const direct=(mv.cat==='spec'?st.spa:st.atk)*mv.power*eff*G.moveAcc(mv.key,m)/100*(G.DEX[m.id].types.includes(mv.type)?1.5:1);
          return {m:x.m,part,direct,score:Math.log1p(part.value)+.65*Math.log1p(direct)};
        });
        push(reduced.slice().sort((x,y)=>y.part.value-x.part.value));
        const blend=reduced.slice().sort((x,y)=>y.score-x.score);
        push(blend);
        push(reduced.slice().sort((x,y)=>y.direct-x.direct));
        const lead=blend.filter(x=>G.isLegend(x.m.id)).slice(0,3);
        for(const l of lead)push([l,...blend]);
      }
      if(foes.length>1){
        const aim=foes.map((_,i)=>Math.max(...choices.map(x=>x.against[i])));
        const group=[],cover=aim.map(()=>0);
        while(group.length<TEAM()){
          let best=null,high=-Infinity;
          for(const x of choices){
            if(!legalTeam(spec,group.concat(x.m.uid)))continue;
            const value=x.against.reduce((v,y,i)=>v+Math.log(1+Math.exp(y-aim[i])/(.12+cover[i])),0);
            if(value>high){high=value;best=x;}
          }
          if(!best)break;
          group.push(best.m.uid);cover.forEach((_,i)=>cover[i]+=Math.exp(best.against[i]-aim[i]));
        }
        if(group.length)drafts.push(group);
      }
      return drafts;
    }


    /* 比较两支队伍（同一组种子上的成对结果）：先比胜率；胜率分不出高下时，比输的时候走得多远
     * （打掉 Boss 多少血 / 联盟打到第几位 / 输在章节的哪一段）。
     * 返回 1 = a 明显更好，-1 = a 明显更差，0 = 还分不出来。方差设了下限，次数少时不轻易下结论。 */
    function paired(a, b) {
      const n = Math.min(a.runs.length, b.runs.length);
      const stat = (f, floor) => {
        let s = 0, s2 = 0;
        for (let i = 0; i < n; i++) { const d = f(a.runs[i]) - f(b.runs[i]); s += d; s2 += d * d; }
        const mean = n ? s / n : 0;
        return { mean, se: n ? Math.sqrt(Math.max(s2 / n - mean * mean, floor / n) / n) : 1 };
      };
      return { n, w: stat((r) => (r.win ? 1 : 0), 1), p: stat((r) => (r.win ? 1 : r.prog || 0), 0.0025) };
    }
    function verdict(c) {
      const Z = 2, w = c.w, p = c.p;
      if (w.mean - Z * w.se > 0) return 1;
      if (w.mean + Z * w.se < 0) return -1;
      if (w.mean >= 0 && p.mean - Z * p.se > 0) return 1;
      if (w.mean <= 0 && p.mean + Z * p.se < 0) return -1;
      return 0;
    }
    /* 胜率相同时比耗时（opts.time 打开才用）：只在 a、b 都赢、ms > 0 的同一批种子上做配对差 d = a.ms − b.ms。
     * 有效配对少于 TIME_PAIRS 不比；差值要超过「最小实际差异」才算（max(TIME_MIN_MS, TIME_MIN_FRAC × 两边胜场平均的较小者)）。
     * 返回 1 = a 明显更快，-1 = a 明显更慢，0 = 平手或不比；pairs 等给实验报告用。全部重放的平均 ms、minMs 都不参与。 */
    const TIME_PAIRS = 8, TIME_Z = 2, TIME_MIN_MS = 1000, TIME_MIN_FRAC = 0.05;
    function timeCmp(a, b) {
      const n = Math.min(a.runs.length, b.runs.length), d = [];
      let sa = 0, sb = 0;
      for (let i = 0; i < n; i++) {
        const x = a.runs[i], y = b.runs[i];
        if (x.win && y.win && x.ms > 0 && y.ms > 0) { d.push(x.ms - y.ms); sa += x.ms; sb += y.ms; }
      }
      const k = d.length;
      if (k < TIME_PAIRS) return { v: 0, pairs: k };
      const mean = d.reduce((s, x) => s + x, 0) / k;
      const se = Math.sqrt(d.reduce((s, x) => s + (x - mean) * (x - mean), 0) / (k - 1) / k);
      const min = Math.max(TIME_MIN_MS, TIME_MIN_FRAC * Math.min(sa / k, sb / k));
      const v = mean + TIME_Z * se < -min ? 1 : mean - TIME_Z * se > min ? -1 : 0;
      return { v, pairs: k, mean, se, min };
    }
    /* 打平：胜率差、推进度差的成对区间（mean ± 2 SE，方差下限同 paired）整个落在 ±dw、±dp 里 */
    const even = (c, dw, dp) => Math.abs(c.w.mean) + 2 * c.w.se <= dw && Math.abs(c.p.mean) + 2 * c.p.se <= dp;
    /* 胜场耗时也打平：有效配对够数，差的区间落在「最小实际差异」里 */
    const timeEven = (a, b) => { const tc = timeCmp(a, b); return tc.pairs >= TIME_PAIRS && Math.abs(tc.mean) + TIME_Z * tc.se <= tc.min; };
    /* 严格字典序：先按 verdict（胜率、推进度）；只有它判不出（0）而且打开了 time，才看耗时 */
    const verdictT = (a, b, time) => { const v = verdict(paired(a, b)); return v !== 0 || !time ? v : timeCmp(a, b).v; };
    /* 汇总之间的粗排（只用来给起点排序和挑展示）：胜率，其次走得多远 */
    const rough = (s) => (s ? s.win * 1000 + (s.prog || 0) : -1);

    /* 某只宝可梦已经学会的招式（能用来禁用的那些），和禁用后还剩不剩能打伤对手的招式 */
    function learned(m) {
      const out = new Map();
      for (const [lv, key] of safe(() => G.learnAllOf(m), [])) {
        if (lv > m.level || out.has(key) || !ns.MOVES || !ns.MOVES[key]) continue;
        out.set(key, safe(() => G.movePower(key, m), 0));
      }
      return out;
    }
    const keepsDamage = (m, ban, have) => { for (const [key, pw] of (have || learned(m))) if (pw > 0 && ban.indexOf(key) < 0) return true; return false; };
    const moveName = (key) => t((ns.MOVES && ns.MOVES[key] && ns.MOVES[key].name) || key);
    const savedBan = (uid) => { const m = G.getMon(uid); return m && Array.isArray(m.ban) ? m.ban.slice() : []; };
    const banOf = (c, uid) => (c.bans && c.bans[uid] ? c.bans[uid] : savedBan(uid));
    const sameSet = (a, b) => a.length === b.length && a.every((x) => b.indexOf(x) >= 0);

    /* 找最强队伍。
     * 起点：游戏优化器给的队伍、现在的队伍、调用方带来的队伍（opts.teams：uid 列表，或 { team, bans, prev }；
     *   prev = 上次找到的最强队伍，要打开 moves 才带它的禁用；队员不在了、不合规、不能参加的跳过），各重放 runs 次。
     * deep：从最好的起点出发爬山 —— 逐个位置换候补（优化器排名前 BENCH 只）、把某一只调到首发、一次换掉最弱的两只；
     *   换人的候选按优化器的克制值增减排序（只排序，一个不少）；
     *   一批 RACE 个候选在同一组种子上赛跑，每轮留下前一半（明显更差、过半还不见起色、和当前最好的打平的直接出局），
     *   跑满 runs 次的按名次逐个和当前最好的比，明显更好才换过去，换了以后从头再试；
     *   跑满 runs 次还判不出、但看着领先的，两边一起加跑（最多 EXTEND × runs 次）再判；打平了就不再加跑。
     *   爬不动了、预算还剩：用固定种子随机换掉最强队伍里的 2–3 只，从那里再爬一次，爬到的比最强的明显更好才换。
     * moves（要 deep）：再试着禁用队员实际用过的招式（或解除已有的禁用）。
     * time：靠耗时赢的候选，胜率、推进度的点估计都不能比当前最好的低（低的先加跑再看）。
     * 收尾：搜索里见过的前 TOP_FEW 支（成员或禁用不同）在第二组种子上各重放 confirm 次，按那组结果挑出最强的
     *   （胜率，其次推进度，打开 time 时再其次耗时），再在第三组种子上重放 confirm 次报出来：搜索、复核、报数三组种子互不重叠。
     * 预算：opts.budget = 搜索阶段（不含复核）最多重放几次，同样的存档和预算每次结果都一样；opts.ms 是兜底的时间上限
     *   （没给 budget 时它就是预算，和以前一样）。
     * io：{ pause(): 让出线程, cancelled(): 是否取消, progress(obj), runMany?(specs, snap): 并行重放，结果按顺序返回 }
     *   有没有 runMany 只影响快慢，不影响结果（赛跑在单线程里也一样跑）。
     * opts.off：只给实验用，关掉某几项改进（'A3' 加跑、'B3' 候补扩大、'R1' 打平就停、'R2' 前几名复核、'R3' 赛跑、
     *   'R4' 按克制值排候选、'R5' 上次的最强队伍当起点、'R6' 跳出山顶）。 */
    const EXTEND = 3, BENCH = 16, PAIR_POOL = 6;
    const TIE_W = 0.02, TIE_P = 0.02, TOP_FEW = 3, RACE = 8;
    // 换石只发生在对局副本内。使用游戏自己的装卸函数，异色、地区、库存和队伍上限均由游戏复查。
    function applyForms(spec,changes){
      const M=ns.Mega;
      for(const x of changes){
        const m=G.getMon(x.uid);
        if(!m||m.id!==x.from||!!m.shiny!==x.shiny||!spec.team.includes(x.uid))return false;
        const result=x.kind==='off'?M.unmega(x.uid):M.evolve(x.key,x.shiny,x.uid);
        if(!result||result.to!==x.to)return false;
      }
      return legalTeam(spec,spec.team);
    }

    // 在多支不同的入围队上做双换和首发重排。按位置组合轮流提名，避免低贡献的两格用光预算。
    function extraTeams(spec,roots,bench,values,limit,forms){
      const M=ns.Mega, plain=[],gear=[],seen=new Set();
      const value=u=>values.get(u)||0;
      const add=(list,team,changes=[])=>{
        const key=team.join(',')+'|'+changes.map(x=>x.uid+'='+x.to).join(',');
        if(seen.has(key)||!legalTeam(spec,team))return false;
        seen.add(key);list.push({team,changes});return true;
      };
      const candidates=[...new Set([...bench,...roots.flat()])].filter(u=>G.getMon(u));
      const grids=[];
      for(const team of roots){
        const pool=candidates.filter(u=>!team.includes(u)).slice(0,18);
        const slots=team.map((u,i)=>i).sort((i,j)=>value(team[i])-value(team[j]));
        const pairSlots=[];
        for(const [k,i] of slots.entries())for(const j of slots.slice(k+1))pairSlots.push([i,j]);
        const pairs=[];
        for(let k=1;k<pool.length;k++)for(let l=0;l<k;l++){
          pairs.push([pool[l],pool[k]],[pool[k],pool[l]]);
        }
        for(const [i,j] of pairSlots)grids.push({team,i,j,pairs,at:0});
        for(let i=1;i<team.length;i++){
          const t=team.slice();[t[0],t[i]]=[t[i],t[0]];add(plain,t);
        }
      }
      // 优先尝试传说和 Mega 同时替换、卡点对策成员，以及来自不同入围队的组合。
      for(const team of roots.slice(0,2)){
        const L=u=>G.isLegend(G.getMon(u).id),X=u=>G.isMegaMon(G.getMon(u));
        const l=team.findIndex(L),x=team.findIndex(X);
        if(l<0||x<0||l===x)continue;
        for(const a of candidates.filter(L).slice(0,4))for(const b of candidates.filter(X).slice(0,4)){
          if(a===team[l]||b===team[x])continue;
          const t=team.slice();t[l]=a;t[x]=b;add(plain,t);
        }
      }
      while(plain.length<limit&&grids.length){
        let more=false;
        for(const g of grids){
          while(g.at<g.pairs.length){
            const team=g.team.slice();[team[g.i],team[g.j]]=g.pairs[g.at++];
            if(add(plain,team)){more=true;break;}
          }
          if(plain.length>=limit)break;
        }
        if(!more)break;
      }
      if(!forms||!M?.open?.())return {plain,gear};
      const options=[],off=new Map();
      for(const m of G.S.mons||[]){
        if(!usableFor(spec,m))continue;
        const gem=M.byMega[m.id],shiny=!!m.shiny;
        if(gem&&!M.homeOf&&!M.unwhy(m)){
          const change={kind:'off',uid:m.uid,key:gem.key,from:m.id,to:ns.FORMS.baseOf(m.id),shiny};
          off.set(m.uid,change);options.push(change);
        }else if(!G.isMegaMon(m)){
          for(const g of M.gemsFor(m.id))if(M.ready(g.key,shiny)>0&&!M.why(m,g.key,shiny))
            options.push({kind:'on',uid:m.uid,key:g.key,from:m.id,to:g.mega,shiny});
        }
      }
      // 同一队可以先卸旧石、再给另一只装石。原本已有两只 Mega 时，试卸其中一只后让两只一起上场。
      options.sort((a,b)=>value(b.uid)-value(a.uid));
      const roster=JSON.stringify(G.S);
      const max=Math.min(100,Math.ceil(limit*.55));
      const offer=(team,changes)=>{
        if(gear.length>=max||new Set(team).size!==team.length)return;
        const key=team.join(',')+'|'+changes.map(x=>x.uid+'='+x.to).join(',');
        if(seen.has(key))return;
        seen.add(key);
        const ok=G.sandbox(JSON.parse(roster),()=>applyForms({...spec,team},changes));
        if(ok)gear.push({team,changes});
      };
      for(let depth=0;depth<6&&gear.length<max;depth++)for(const team of roots){
        const held=team.find(u=>G.isMegaMon(G.getMon(u)));
        const slots=team.map((u,i)=>i).sort((i,j)=>value(team[i])-value(team[j]));
        for(const x of options){
          if(gear.length>=max)break;
          const t=team.slice();
          if(!t.includes(x.uid)){
            const pos=slots[depth];if(pos==null)continue;
            t[pos]=x.uid;
          }else if(depth)continue;
          const changes=[x];
          if(x.kind==='on'&&held&&t.includes(held)){
            if(!off.has(held))continue;
            changes.unshift(off.get(held));
          }
          offer(t,changes);
          if(x.kind==='off'&&held===x.uid){
            for(const u of off.keys())if(!t.includes(u)){
              const p=slots.filter(i=>t[i]!==held)[0];
              if(p!=null){const both=t.slice();both[p]=u;offer(both,changes);}
            }
          }
        }
      }
      return {plain,gear};
    }


    async function best(spec, opts, io) {
      opts = opts || {};
      const off = new Set(opts.off || []), on = (k) => !off.has(k);
      const runs = Math.max(8, opts.runs || 20);
      const confirm = Math.max(runs, opts.confirm || runs);
      const deep = !!opts.deep, withMoves = deep && !!opts.moves;
      // time：胜率、推进度都分不出时再比胜场耗时；同时不再因为 100% 胜率提前停
      const time = !!opts.time;
      const t0 = Date.now(), total = opts.ms || (deep ? 25000 : 8000);
      const budget = opts.budget > 0 ? Math.round(opts.budget) : 0;
      let spent = 0, capped = false;
      // 要试招式时，换队员最多用掉三分之二，留一段给招式
      const share = (f) => (budget ? Math.round(budget * f) : t0 + Math.round(total * f));
      let until = share(withMoves ? 2 / 3 : 1);
      const late = () => {
        if (io.cancelled()) return true;
        if (!budget) return Date.now() > until;
        if (Date.now() > t0 + total) { capped = true; return true; }
        return spent >= until;
      };
      const base = (opts.seed >>> 0) || 0x5eed1;
      const seedOf = (i) => (base + Math.imul(i + 1, 2654435761)) >>> 0;
      const snap = need();
      const make = (label, team, bans) => ({ label, team: team.slice(), bans: bans || {}, runs: [], summary: null });
      const sig = (c) => c.team.join(',') + '|' + c.team.map((u) => banOf(c, u).slice().sort().join('+')).join(',');
      // 已选过的队伍（多轮排除用）：按 uid+禁招签名跳过，不把种类 ban 掉
      const EX = new Set(opts.exclude || []);
      const blocked = (c) => EX.has(sig(c));
      // 见过的配置（sig → 候选）：同一个配置再出现时接着用它已有的重放（种子一样，结果也一样）
      const known = new Map();
      const keep = (c) => { const k = sig(c); if (!known.has(k)) known.set(k, c); return known.get(k); };
      /* 把几个候选各补到 n 次，一次交给 runMany（Worker 都有活干）；没有 runMany 时逐个跑。
       * offset 给了的是复核用的种子，不算进搜索预算 */
      async function extendAll(list, offset) {
        const want = new Map();
        for (const [c, n] of list) want.set(c, Math.max(want.get(c) || 0, n));
        const jobs = [];
        for (const [c, n] of want) for (let i = c.runs.length; i < n; i++) jobs.push({ c, i });
        for (let at = 0; at < jobs.length && !io.cancelled();) {
          const part = jobs.slice(at, at + 128);
          let out;
          if (io.runMany) out = await io.runMany(part.map((j) => Object.assign({}, spec, { team: j.c.team, bans: j.c.bans, eliteChanges:j.c.changes, seed: seedOf((offset || 0) + j.i) })), snap);
          else {
            out = [];
            for (const j of part) {
              if (io.cancelled()) break;
              out.push(runOnce(Object.assign({}, spec, { team: j.c.team, bans: j.c.bans, eliteChanges:j.c.changes, snap, seed: seedOf((offset || 0) + j.i) })));
              if (out.length % 4 === 0) await io.pause();
            }
          }
          // 每个候选的任务是连在一起、按次序排的：只收前面连续的一段，runs[i] 总是第 i 个种子
          const got = out ? out.length : 0;
          for (let k = 0; k < got; k++) if (part[k].c.runs.length === part[k].i) part[k].c.runs.push(out[k]);
          if (!offset) spent += got;
          if (got < part.length) break;
          at += part.length;
        }
        for (const c of want.keys()) c.summary = summarize(c.runs);
      }
      const extend = async (c, n, offset) => { await extendAll([[c, n]], offset); return c; };

      const opt = optimizer(spec);
      const values = opt.values || new Map();
      const current = teamFor(spec).map((m) => m.uid);
      // 玩家的预选（opts.pool，最多 10 只）：能参加这场挑战的那几只
      const pre = (opts.pool || []).filter((u, i, l) => l.indexOf(u) === i).map((u) => G.getMon(u)).filter((m) => m && usableFor(spec, m)).map((m) => m.uid);
      const starts = [];
      const add = (label, team, bans) => {
        if (!team || !team.length || !legalTeam(spec, team)) return;
        const cand = make(label, team, bans);
        if (blocked(cand)) return;
        if (starts.some((x) => sig(x) === sig(cand))) return;
        starts.push(keep(cand));
      };
      add('optimizer', opt.team);
      add('current', current);
      if(deep&&on('challenge46'))for(const team of eliteDrafts(spec))add('coverage',team);
      (opts.teams || []).forEach((x) => {
        const team = Array.isArray(x) ? x : x && Array.isArray(x.team) ? x.team : null;
        if (!team) return;
        if (x.prev) {
          if (!on('R5') || !team.every((u) => { const m = G.getMon(u); return m && usableFor(spec, m); })) return;
          const bans = {};
          if (withMoves && x.bans) for (const u of team) if (Array.isArray(x.bans[u])) bans[u] = x.bans[u].slice();
          add('previous', team, bans);
        } else add('given', team);
      });
      // 预选建一支起点队伍：优化器只在预选里挑，凑不满就按优化器的排名从全部里补
      if (pre.length) {
        const team = optimizer(spec, [], pre).team.slice();
        for (const u of (opt.bench || []).concat(opt.team)) {
          if (team.length >= TEAM()) break;
          if (team.indexOf(u) < 0 && legalTeam(spec, team.concat([u]))) team.push(u);
        }
        add('preselect', team);
      }
      if (on('R3')) {
        await extendAll(starts.map((c) => [c, runs]));
        for (const c of starts) io.progress({ stage: c.label, team: c.team, summary: c.summary });
      } else {
        for (const c of starts) {
          await extend(c, runs);
          io.progress({ stage: c.label, team: c.team, summary: c.summary });
          if (io.cancelled()) break;
        }
      }
      let top = starts.slice().sort((a, b) => rough(b.summary) - rough(a.summary))[0] || null;
      // 打开 time 时，粗排并列的起点再按字典序比一次（verdict 判不出才看耗时）
      if (time && top) for (const c of starts) if (c !== top && c.runs.length >= runs && verdictT(c, top, true) > 0) top = c;
      let tried = new Set(starts.map(sig));
      let count = 0, quiet = false;
      const done = () => !time && top.summary.win >= 0.995 && top.runs.length >= runs;
      // R1：和当前最好的打平（打开 time 时耗时也要打平）就当作「不更好」，不再跑满、不再加跑
      const tie = (c) => on('R1') && even(paired(c, top), TIE_W, TIE_P) && (!time || timeEven(c, top));
      // 过半还不见起色
      const lagging = (cmp) => (time ? cmp.w.mean < 0 || (cmp.w.mean <= 0 && cmp.p.mean < 0) : cmp.w.mean <= 0 && cmp.p.mean <= 0);

      async function decide(c) {
        let cmp = paired(c, top);
        let pv = verdict(cmp);
        let v = pv !== 0 || !time ? pv : timeCmp(c, top).v;
        if (!on('A3')) return v > 0;
        const most = EXTEND * runs;
        const leaningCmp = () => {
          if (cmp.w.mean !== 0) return cmp.w.mean > 0;
          if (cmp.p.mean !== 0) return cmp.p.mean > 0;
          if (!time) return false;
          const tc = timeCmp(c, top);
          return tc.pairs >= TIME_PAIRS && tc.mean < 0;
        };
        const tieCmp = () => on('R1') && even(cmp, TIE_W, TIE_P) && (!time || timeEven(c, top));
        // 打开 time 时，胜率点估计更低却靠耗时赢的，也先加跑，看胜率到底低不低
        while ((v === 0 ? leaningCmp() : (time && v > 0 && pv === 0 && cmp.w.mean < 0)) && c.runs.length < most && !late()) {
          if (v === 0 && tieCmp()) return false;
          const n = Math.min(c.runs.length + 4, most);
          await extendAll([[top, n], [c, n]]);
          if (io.cancelled()) return false;
          cmp = paired(c, top);
          pv = verdict(cmp);
          v = pv !== 0 || !time ? pv : timeCmp(c, top).v;
        }
        // 靠耗时赢的，胜率、推进度的点估计都不能更低：不然每一步「差不多、快一点」累积起来胜率会一路往下掉
        if (v > 0 && time && pv === 0 && (cmp.w.mean < 0 || cmp.p.mean < 0)) return false;
        return v > 0;
      }
      /* 一个候选和当前最好的比：每 4 次看一眼，明显更差（或过半还不见起色、或打平了）就停 */
      async function trial(c) {
        tried.add(sig(c));
        count++;
        for (let n = 8; ; n += 4) {
          await extend(c, Math.min(n, runs));
          if (io.cancelled()) return false;
          const cmp = paired(c, top), v = verdict(cmp);
          // 提前终止只看胜率和推进度；打开 time 时，胜率、推进度都打平的候选要跑满 runs 次才比耗时
          if (v < 0) return false;
          if (tie(c)) return false;
          if (c.runs.length >= runs) return decide(c);
          if (c.runs.length >= runs / 2 && lagging(cmp)) return false;
        }
      }
      /* 一批候选赛跑（R3）：同一组种子，每轮补到 n 次，明显更差 / 过半不见起色 / 打平的出局，剩下的留前一半，n 翻倍到 runs；
       * 跑满 runs 次的按名次逐个和当前最好的比（decide），第一个明显更好的就是赢家 */
      async function race(batch) {
        for (const c of batch) tried.add(sig(c));
        count += batch.length;
        // 名次：成对差的胜率，其次推进度，打开 time 时再其次胜场耗时；都一样按原来的顺序（sort 是稳定的）
        const rank = (list) => {
          const m = new Map(list.map((c) => [c, paired(c, top)]));
          const tm = time ? new Map(list.map((c) => { const tc = timeCmp(c, top); return [c, tc.pairs >= TIME_PAIRS ? tc.mean : 0]; })) : null;
          return list.slice().sort((a, b) => (m.get(b).w.mean - m.get(a).w.mean) || (m.get(b).p.mean - m.get(a).p.mean) || (tm ? tm.get(a) - tm.get(b) : 0));
        };
        let alive = batch;
        // 首轮略微放宽（10 次起，留前 60%），减少好队伍因早期波动被误杀
        const startN = runs >= 16 ? 10 : Math.min(8, runs);
        for (let n = startN; ; n = Math.min(runs, n * 2)) {
          await extendAll(alive.map((c) => [c, n]).concat([[top, n]]));
          if (io.cancelled()) return null;
          alive = alive.filter((c) => { const cmp = paired(c, top); return verdict(cmp) >= 0 && !tie(c) && !(n < runs && n > startN && n >= runs / 2 && lagging(cmp)); });
          if (!alive.length || n >= runs) break;
          if (late()) return null;
          alive = rank(alive).slice(0, Math.max(1, Math.ceil(alive.length * (n === startN ? 0.6 : 0.5))));
        }
        for (const c of rank(alive)) {
          if (late()) break;
          if (await decide(c)) return c;
        }
        return null;
      }
      async function climb(neighbours, stage) {
        const moveTo = (c) => {
          top = c;
          if (!quiet) io.progress({ stage, team: c.team, summary: c.summary, tried: count });
        };
        const tick = () => io.progress({ stage: stage === 'moves' ? 'trying-moves' : 'searching', tried: count });
        for (;;) {
          if (late() || done()) return;
          let moved = false;
          if (on('R3')) {
            let batch = [];
            const go = async () => { const w = await race(batch); batch = []; tick(); if (w) { moveTo(w); moved = true; } };
            for (const x of neighbours(top)) {
              if (late() || done()) return;
              const c = keep(x);
              if (blocked(c) || tried.has(sig(c)) || batch.indexOf(c) >= 0) continue;
              batch.push(c);
              if (batch.length >= RACE) { await go(); if (moved) break; }
            }
            if (!moved && batch.length && !late() && !done()) await go();
          } else {
            for (const x of neighbours(top)) {
              if (late() || done()) return;
              const c = keep(x);
              if (blocked(c) || tried.has(sig(c))) continue;
              const better = await trial(c);
              if (count % 3 === 0) tick();
              if (better) { moveTo(c); moved = true; break; }
            }
          }
          if (!moved) return;
        }
      }

      if (deep && top && !done()) {
        const valueOf = (u) => (values.has(u) ? values.get(u) : 0);
        const bench = [];
        // 候补：预选排最前（单独留位），然后优化器排名、异常/控制特化宠（R7）、当前队员
        const specs = on('R7') ? (opt.specialists || []) : [];
        pre.concat(on('B3') ? opt.bench || [] : opt.ranked.map((r) => r.uid)).concat(specs).concat(current).forEach((u) => { if (bench.indexOf(u) < 0) bench.push(u); });
        const leaderCache = new Map();
        const leaderCounters = (cur) => {
          if (!on('R7') || !cur.runs.length) return [];
          const counts = {};
          for (const r of cur.runs) if (!r.win && r.leader) counts[r.leader] = (counts[r.leader] || 0) + 1;
          const worst = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
          if (!worst || counts[worst] < 2) return [];
          if (!leaderCache.has(worst)) leaderCache.set(worst, countersForLeader(spec, worst, 3));
          return leaderCache.get(worst);
        };
        const contribMap = (cur) => {
          const sum = {};
          let total = 0;
          for (const r of cur.runs) {
            if (!r.contrib) continue;
            for (const u of Object.keys(r.contrib)) {
              const v = r.contrib[u] || 0;
              if (v > 0) { sum[u] = (sum[u] || 0) + v; total += v; }
            }
          }
          return total > 0 ? sum : null;
        };
        const swaps = function* (cur) {
          // 失败驱动注入：把卡点馆主的对策宠动态补进候补池（最多额外 3 只）
          const extra = leaderCounters(cur);
          const merged = bench.slice();
          for (const u of extra) if (merged.indexOf(u) < 0) merged.push(u);
          const limit = (on('B3') ? BENCH : 10) + pre.length + Math.min(4, specs.length) + extra.length;
          const pool = merged.filter((u) => cur.team.indexOf(u) < 0).slice(0, limit);
          // R8：优先从实战贡献（伤害/出手机会）最低的槽位换起，没有实战数据时退回静态 valueOf
          const cm = on('R8') ? contribMap(cur) : null;
          const slots = cur.team.map((u, i) => i).sort((a, b) => {
            if (cm) {
              const ca = cm[cur.team[a]] || 0, cb = cm[cur.team[b]] || 0;
              if (ca !== cb) return ca - cb;
            }
            return valueOf(cur.team[a]) - valueOf(cur.team[b]);
          });
          // R4：按克制值的增减排（换进来的减去换下去的），只排序、不删
          const byGain = (list) => (on('R4') ? list.sort((a, b) => b.gain - a.gain) : list);
          const singles = [];
          for (const slot of slots) {
            for (const uid of pool) {
              const team = cur.team.slice();
              team[slot] = uid;
              if (legalTeam(spec, team)) singles.push({ team, gain: valueOf(uid) - valueOf(cur.team[slot]) });
            }
          }
          for (const x of byGain(singles)) yield make('search', x.team, cur.bans);
          // 出场顺序：把某一只调到首发；R9 在 3 人以上队伍里再补相邻两两换位
          for (let i = 1; i < cur.team.length; i++) {
            const team = [cur.team[i]].concat(cur.team.filter((u, q) => q !== i));
            yield make('search', team, cur.bans);
          }
          if (on('R9') && cur.team.length >= 3) {
            for (let i = 1; i < cur.team.length - 1; i++) {
              const team = cur.team.slice();
              const tmp = team[i]; team[i] = team[i + 1]; team[i + 1] = tmp;
              yield make('search', team, cur.bans);
            }
          }
          // 一次换两只：最弱的两个位置，换成候补里的前几只
          if (cur.team.length >= 2) {
            const [s1, s2] = slots;
            const head = pool.slice(0, on('B3') ? PAIR_POOL : 4), pairs = [];
            for (let a = 0; a < head.length; a++) {
              for (let b = a + 1; b < head.length; b++) {
                const team = cur.team.slice();
                team[s1] = head[a];
                team[s2] = head[b];
                if (legalTeam(spec, team)) pairs.push({ team, gain: valueOf(head[a]) + valueOf(head[b]) - valueOf(cur.team[s1]) - valueOf(cur.team[s2]) });
              }
            }
            for (const x of byGain(pairs)) yield make('search', x.team, cur.bans);
          }
        };
        await climb(swaps, 'search');

        // R6：跳出山顶。用固定种子随机换掉最强队伍里的 2–3 只，从那里再爬；爬到的比最强的明显更好才换。
        // 每次至少要剩 4 × runs 次预算；没有按次数的预算时不做
        if (on('R6') && budget && top) {
          const rnd = seeded(base ^ 0x6a09e667);
          let fails = 0;
          while (!late() && !done() && until - spent >= 4 * runs && fails < 20) {
            const peak = top, team = peak.team.slice();
            const slots = team.map((u, i) => i);
            for (let i = slots.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; }
            const k = Math.min(team.length, 2 + (rnd() < 0.5 ? 1 : 0));
            const pool = bench.filter((u) => team.indexOf(u) < 0);
            for (const s of slots.slice(0, k)) {
              const left = pool.filter((u) => team.indexOf(u) < 0);
              if (left.length) team[s] = left[Math.floor(rnd() * left.length)];
            }
            const cand = make('search', team, peak.bans);
            if (!legalTeam(spec, team) || blocked(cand) || sig(cand) === sig(peak)) { fails++; continue; }
            const start = keep(cand);
            const before = spent, seen = tried;
            tried = new Set([sig(start)]);
            quiet = true;
            await extend(start, runs);
            top = start;
            await climb(swaps, 'search');
            const local = top;
            top = peak;
            quiet = false;
            for (const s of tried) seen.add(s);
            tried = seen;
            // 这一圈全是见过的配置（一次新的重放都没花）也算一次落空，免得原地打转
            fails = spent > before ? 0 : fails + 1;
            if (io.cancelled()) break;
            if (local !== peak && local.runs.length >= runs && await decide(local)) {
              top = local;
              io.progress({ stage: 'search', team: local.team, summary: local.summary, tried: count });
            }
          }
        }
      }

      until = share(1);
      if (withMoves && top && !done()) {
        await climb(function* (cur) {
          // 队员在重放里实际用过的招式，用得多的先试；已经禁用的试着解除
          const used = {};
          for (const r of cur.runs) for (const uid of Object.keys(r.used || {})) for (const key of Object.keys(r.used[uid])) {
            const u = used[uid] || (used[uid] = {});
            u[key] = (u[key] || 0) + r.used[uid][key];
          }
          // 先试解除（禁了好几招的先一次全解，再一招一招解），再试禁用新的；每一类都把全队过一遍再进下一类
          const mons = cur.team.map((uid) => ({ uid, m: G.getMon(uid) })).filter((x) => x.m).map((x) => Object.assign(x, { ban: banOf(cur, x.uid), have: learned(x.m) }));
          const withBan = (uid, list) => make('moves', cur.team, Object.assign({}, cur.bans, { [uid]: list }));
          for (const x of mons) if (x.ban.filter((k) => x.have.has(k)).length > 1) yield withBan(x.uid, []);
          for (const x of mons) for (const key of x.ban) if (x.have.has(key)) yield withBan(x.uid, x.ban.filter((k) => k !== key));
          for (const x of mons) {
            const u = used[x.uid] || {};
            const keys = Object.keys(u).filter((k) => x.have.has(k) && x.ban.indexOf(k) < 0).sort((p, q) => u[q] - u[p]);
            for (const key of keys) {
              const next = x.ban.concat([key]);
              if (keepsDamage(x.m, next, x.have)) yield withBan(x.uid, next);
            }
          }
        }, 'moves');
      }

      // 报数用的种子（第三组）；R2 的复核用另一组（第二组）。搜索用的编号从 0 起，最多 EXTEND × runs
      const fresh = runs * 7 + 1000, again = fresh + 100000;
      let pick = top, shown = null, now = null;
      // R2：搜索里见过的前几名（保留顺位与禁用差异）在第二组种子上复核，接近时对前两名加赛决胜
      if (top && on('R2') && !io.cancelled()) {
        const few = [top], keys = new Set([sig(top)]);
        for (const c of Array.from(known.values()).filter((x) => x.runs.length >= runs && x.summary).sort((a, b) => (rough(b.summary) - rough(a.summary)) || (time ? ((a.summary.winMs || Infinity) - (b.summary.winMs || Infinity)) : 0))) {
          if (few.length >= TOP_FEW) break;
          if (!keys.has(sig(c))) { keys.add(sig(c)); few.push(c); }
        }
        if (few.length > 1) {
          io.progress({ stage: 'confirm', tried: count });
          const checks = few.map((c) => make(c.label, c.team, c.bans));
          await extendAll(checks.map((c) => [c, confirm]), again);
          if (!io.cancelled()) {
            const betterCheck = (a, b) => a.summary.win > b.summary.win || (a.summary.win === b.summary.win && (a.summary.prog > b.summary.prog || (a.summary.prog === b.summary.prog && time && timeCmp(a, b).v > 0)));
            const order = checks.map((_, i) => i).sort((i, j) => (betterCheck(checks[j], checks[i]) ? 1 : betterCheck(checks[i], checks[j]) ? -1 : 0));
            if (order.length >= 2) {
              const c1 = checks[order[0]], c2 = checks[order[1]];
              if (Math.abs(c1.summary.win - c2.summary.win) < 0.08 && c1.summary.win > 0 && c1.summary.win < 1) {
                const extraN = confirm + Math.min(confirm, 20);
                await extendAll([[c1, extraN], [c2, extraN]], again);
              }
            }
            if (!io.cancelled()) {
              let w = 0;
              for (let i = 1; i < checks.length; i++) if (betterCheck(checks[i], checks[w])) w = i;
              pick = few[w];
            }
          }
        }
      }
      const profile=spec.tier&&[128,512,1024].includes(opts.eliteN)?opts.eliteN:0;
      const reportN=profile||confirm;
      let gearFinal=null,report=null;
      if(profile&&pick&&!io.cancelled()){
        const limits={128:[5000,108,12,48,96],512:[15000,238,20,88,240],1024:[50000,580,32,160,512]};
        const [maxCost,width,qual,second,final]=limits[profile];
        const enough=()=>!io.cancelled()&&Date.now()<t0+total;
        const original=pick;
        const rank=(a,b)=>rough(b.summary)-rough(a.summary)||(time?((a.summary.winMs||Infinity)-(b.summary.winMs||Infinity)):0);
        const shortlist=Array.from(known.values()).filter(x=>x.summary&&x.runs.length>=runs&&!blocked(x)).sort(rank);
        const roots=[pick.team],groups=new Set([pick.team.slice().sort().join(',')]);
        for(const c of shortlist){
          const group=c.team.slice().sort().join(',');
          if(groups.has(group)||c.team.length!==pick.team.length)continue;
          groups.add(group);roots.push(c.team);if(roots.length>=3)break;
        }
        const currentOK=current.length&&legalTeam(spec,current);
        const control=currentOK?make('current',current):null;
        const seen=new Set();
        const eligible=(c)=>{
          const k=sig(c)+'|'+JSON.stringify(c.changes||[]);
          if(seen.has(k)||blocked(c))return false;
          seen.add(k);return true;
        };
        const baseTeams=[pick,...(control?[control]:[]),...shortlist.slice(0,8)].map(c=>make(c.label,c.team,c.bans)).filter(eligible);
        let normal=baseTeams.slice(),gear=[];
        const prefix=311000;
        report={profile,maxCost,extra:0,forms:0,checked:0,prior:original.team};
        // 不动石头的队伍始终保留一条独立赛道，换石仅作为可选的对照结果。
        let cross=pick.summary.win<1||time;
        if(!cross&&enough()){
          // 少量初选样本全胜时再检查一轮，防止在接近但未达全胜的挑战上过早停下。
          const probe=make(pick.label,pick.team,pick.bans);
          await extend(probe,48,408000);
          spent+=probe.runs.length;
          cross=probe.summary.win<1;
        }
        if(enough()&&cross){
          const pool=[...pre,...(opt.bench||[]).slice(0,9),...(opt.specialists||[]),...roots.flat(),...(opt.bench||[])];
          const list=extraTeams(spec,roots,pool,values,width,opts.eliteForms!==false);
          const convert=row=>Object.assign(make('combined',row.team),{changes:row.changes});
          normal.push(...list.plain.map(convert).filter(eligible));
          gear=list.gear.map(convert);
          report.extra=normal.length-baseTeams.length;report.forms=gear.length;
        }
        count+=report.extra+report.forms;
        // 各候选使用相同的随机序列，整轮跑完才采纳排名。超时保留已完成的轮次。
        let leader=null,optional=null;
        for(const [round,n,retain] of [[1,qual,10],[2,second,3],[3,final,1]]){
          if(!enough()){capped=!io.cancelled();break;}
          const rows=normal.concat(gear),cost=rows.reduce((v,c)=>v+n-c.runs.length,0);
          if(spent+cost>maxCost)break;
          let complete=true;
          for(let i=0;i<rows.length;i+=6){
            if(!enough()){complete=false;capped=!io.cancelled();break;}
            const block=rows.slice(i,i+6);
            io.progress({stage:'cross',round,n,at:i,total:rows.length,tried:count});
            await extendAll(block.map(c=>[c,n]),prefix);
            if(block.some(c=>c.runs.length!==n)){complete=false;break;}
            spent+=block.reduce((v,c)=>v+n-(c.completed||0),0);
            for(const c of block)c.completed=n;
          }
          if(!complete||io.cancelled())break;
          normal.sort(rank);gear.sort(rank);
          leader=normal[0];optional=gear[0];
          report.checked=n;
          normal=normal.slice(0,retain);gear=gear.slice(0,Math.ceil(retain/2));
          // 原方案和原队一直留到最后，不因初筛波动出局。
          for(const c of baseTeams.slice(0,currentOK?2:1))if(!normal.includes(c))normal.push(c);
          if(!cross&&leader.summary.win===1)break;
        }
        if(leader&&report.checked>=second){
          const incumbent=baseTeams[0],d=paired(leader,incumbent);
          // 从大量组合里挑出的第一名容易偏高。换掉基础方案之前，再进行一次独立的成对检验。
          if(leader!==incumbent&&enough()&&(d.w.mean>0||d.w.mean===0&&(d.p.mean>0||time&&timeCmp(leader,incumbent).v>0))){
            const check=[leader,incumbent].map(c=>make(c.label,c.team,c.bans));
            const validation=Math.min(384,profile);
            io.progress({stage:'challenge53',n:validation,tried:count});
            await extendAll(check.map(c=>[c,validation]),523000);
            if(check.every(c=>c.runs.length===validation)){
              const cmp=paired(check[0],check[1]);
              const gained=cmp.w.mean>cmp.w.se||cmp.w.mean===0&&d.w.mean===0&&
                (cmp.p.mean>cmp.p.se||time&&cmp.p.mean>=0&&timeCmp(check[0],check[1]).v>0);
              report.duel={n:validation,gained,delta:cmp.w.mean};
              if(gained)pick=leader;
            }
          }
          if(optional)gearFinal=Object.assign(make('mega',optional.team),{changes:optional.changes});
        }
      }


      // 用没用过的种子给最强的和现在的队伍各重放 confirm 次（需同时确认时合并并行跑）
      if (pick && !io.cancelled()) {
        io.progress({ stage: 'confirm', tried: count });
        const cur = starts.find((x) => x.label === 'current') || (current.length && legalTeam(spec, current) ? make('current', current) : null);
        const shownCand = make(pick.label, pick.team, pick.bans);
        const sameAsPick = !!(cur && sig(cur) === sig(pick));
        if(report){
          const nowCand=!opts.noCurrent&&cur&&!sameAsPick?make('current',cur.team):null;
          // 原队和若干不同的入围阵容用相同条件比较。快队保持原有招式，避免误把禁招后的时间交给原队。
          const speed=[];
          if(opts.fastMin59>0){
            const seen=new Set();
            const enter=c=>{
              if(!c||seen.has(c.team.join()))return;
              seen.add(c.team.join());
              speed.push(sameSet(Object.keys(c.bans||{}),[])?c:make('speed',c.team));
            };
            enter(shownCand);enter(nowCand);
            for(const c of Array.from(known.values()).filter(c=>c.runs.length>=runs&&c.summary?.win>=opts.fastMin59*.75).sort((a,b)=>a.summary.ms/a.summary.win-b.summary.ms/b.summary.win)){
              if(speed.length>=5)break;
              enter(make('speed',c.team));
            }
          }
          const lane=[...new Set([shownCand,nowCand,gearFinal,...speed].filter(Boolean))];
          for(let amount=0;amount<reportN&&!io.cancelled();amount+=64){
            io.progress({stage:'elite-report',at:amount,total:reportN,tried:count});
            await extendAll(lane.map(c=>[c,Math.min(reportN,amount+64)]),fresh);
          }
          shown=shownCand;now=sameAsPick?shown:nowCand;
          if(speed.length&&!io.cancelled()){
            const ranking=speed.filter(c=>c.summary?.n===reportN&&c.summary.win>=opts.fastMin59&&c.summary.ms>0)
              .sort((a,b)=>a.summary.ms/a.summary.win-b.summary.ms/b.summary.win);
            const f=ranking[0];
            report.speed59={limit:opts.fastMin59,count:speed.length,fast:f?{team:f.team,mons:f.team.map(u=>brief(G.getMon(u))),summary:f.summary,per:f.summary.ms/f.summary.win}:null};
          }
          report.sampling=now&&now!==shown?paired(shown,now).w:null;
          if(gearFinal&&gearFinal.runs.length===reportN){
            const changes=gearFinal.changes;
            report.mega={team:gearFinal.team,changes,summary:gearFinal.summary,delta:paired(gearFinal,shown).w,
              mons:gearFinal.team.map(uid=>({...brief(G.getMon(uid)),id:changes.find(x=>x.uid===uid)?.to||G.getMon(uid).id}))};
          }
        }else if (opts.noCurrent) {
          shown = await extend(shownCand, confirm, fresh);
          now = { team: cur ? cur.team : current, summary: null };
        } else if (cur && !sameAsPick) {
          const nowCand = make('current', cur.team);
          await extendAll([[shownCand, confirm], [nowCand, confirm]], fresh);
          shown = shownCand;
          now = nowCand;
        } else {
          shown = await extend(shownCand, confirm, fresh);
          now = cur ? shown : null;
        }
      } else if (pick) {
        shown = pick;
        now = starts.find((x) => x.label === 'current') || null;
        if (now && opts.noCurrent) now = { team: now.team, summary: null };
      }
      // 和存档里不一样的禁用：uid → { ban: 完整列表, add: [招式名], remove: [招式名] }
      const bans = {};
      if (shown) {
        for (const uid of shown.team) {
          const want = banOf(shown, uid), had = savedBan(uid);
          if (sameSet(want, had)) continue;
          bans[uid] = { ban: want.slice(), add: want.filter((k) => had.indexOf(k) < 0).map(moveName), remove: had.filter((k) => want.indexOf(k) < 0).map(moveName) };
        }
      }
      // 编队按钮只动队位。若另有禁招建议，用同一批复核种子计算只编队的结果。
      let assigned77=null;
      if(shown&&Object.keys(bans).length&&spec.kind==='zone'&&(LZ.get(spec.id)?.mega||LZ.get(spec.id)?.wb)&&!io.cancelled()){
        const original=await extend(make('assigned',shown.team),shown.runs.length,fresh);
        assigned77=original.summary;
      }
      // 复核结果上，最强的和现在的队伍在胜场耗时上的成对比较（只给界面 / 实验看）
      const timeVs = time && shown && now && now.summary && shown !== now ? timeCmp(shown, now) : null;
      return {
        time, timeVs, spent, budget:report?.maxCost||budget, capped,report,
        best: shown ? { team: shown.team, summary: shown.summary, from: pick.label, bans,assigned77 } : null,
        current: now ? { team: now.team, summary: now.summary } : null,
        optimizer: opt.team, ranked: opt.ranked, tried: count, cancelled: io.cancelled(),
      };
    }

    /* ---------- 概览：现在有哪些挑战 ---------- */
    /* 把副本里的游戏时钟拨到 ms 再执行 fn（开放时段都读这个时钟） */
    function clockAt(ms, fn) {
      const clock = ns.Clock;
      if (!clock || typeof clock.now !== 'function') return fn();
      const old = clock.now;
      try { clock.now = () => ms; } catch (e) { return fn(); }
      try { return fn(); } finally { try { clock.now = old; } catch (e) { /* ignore */ } }
    }
    /* 此刻开着的，到几点关（每小时粗探一次，再二分到 1 分钟）；24 小时内一直开着返回 null */
    function closesAt(open, at) {
      const ok = (ms) => clockAt(ms, () => !!safe(open, false));
      if (!ok(at)) return at;
      let prev = at;
      for (let t = at + 3600000; t <= at + 24 * 3600000; t += 3600000) {
        if (!ok(t)) { let lo = prev, hi = t; while (hi - lo > 60000) { const mid = Math.floor((lo + hi) / 2); if (ok(mid)) lo = mid; else hi = mid; } return hi; }
        prev = t;
      }
      return null;
    }
    /* 游戏查询区域状态时会顺手在存档里补一些字段，所以概览也放在副本里算 */
    function overview() { return G.sandbox(JSON.parse(need()), overviewNow); }
    function overviewNow() {
      const adv = G.S.adv || {};
      const unlocked = adv.unlocked || 0;
      const at = safe(() => G.time(), Date.now());
      const regions = S.REGIONS.filter((r) => r.key && S.firstChapterOf(r.key) >= 0).map((r) => {
        const open = !!safe(() => S.regionUnlocked(r.key, adv), false) || r.key === 'kanto';
        const all = S.chaptersOf(r.key);
        const gymOf = (ch) => S.CHAPTERS[ch].steps.filter((s) => s.kind === 'gym').map((s) => ({
          leader: t(s.leader), badge: s.badge || null, type: s.type || null, beaten: !!safe(() => A.leaderBeaten(s, ch), false),
          team: safe(() => S.gymTeam(ch, s), s.team || []).map(([id, level]) => ({ id, level })),
        }));
        const chapters = all.filter((ch) => !S.CHAPTERS[ch].league).map((ch) => ({
          chapter: ch, name: t(S.CHAPTERS[ch].name), cap: safe(() => S.capOf(ch), null), unlocked: ch <= unlocked, cleared: ch < unlocked, gyms: gymOf(ch),
        })).filter((c) => c.gyms.length);
        const leagueCh = all.filter((ch) => S.CHAPTERS[ch].league);
        const league = leagueCh.length ? {
          chapters: leagueCh, unlocked: leagueCh[0] <= unlocked, done: !!safe(() => G.regionDone(r.key), false), cap: safe(() => S.capOf(leagueCh[leagueCh.length - 1]), null),
          members: leagueCh.map((ch) => { const g = gymOf(ch)[0] || {}; return { chapter: ch, leader: g.leader || t(S.CHAPTERS[ch].name), beaten: !!g.beaten, team: g.team || [] }; }),
        } : null;
        const eliteLeague = C.ELITE && C.ELITE.ON && league ? {
          open: !!safe(() => LZ.leagueOpen(r.key), false), next: safe(() => LZ.leagueNext(r.key), null), best: safe(() => LZ.leagueBest(r.key), 0),
          team: savedTeam('league:' + r.key),
        } : null;
        if (eliteLeague && eliteLeague.open) eliteLeague.closes = closesAt(() => LZ.leagueOpen(r.key), at);
        return { key: r.key, name: t(r.name), open, chapters, league, eliteLeague };
      });
      const ugOpen = !!safe(() => ns.Underground.unlocked(), false);
      // 游戏的传说区域有两张表：ZONES（可以进去抓的）和 ROAM_ZONES（游走传说抓到以后才有的精英区域，进度页里和前者排在一起）
      const zones = (LZ ? LZ.ZONES.concat(LZ.ROAM_ZONES || []) : []).map((z) => {
        const state = safe(() => LZ.state(z), 'locked');
        const foe = safe(() => LZ.foe(z), z.id);
        const progress = safe(() => LZ.progress(z), null);
        const eliteNext = safe(() => LZ.eliteNext(z.id), null);
        const eliteOpen = C.ELITE && C.ELITE.ON && !!safe(() => LZ.eliteOpen(z), false);
        return {
          // closes：开着的区域（精英档）按游戏时钟开到几点
          closes: state === 'open' ? closesAt(() => LZ.state(z) === 'open', at) : null, eliteCloses: eliteOpen ? closesAt(() => LZ.eliteOpen(z), at) : null,
          id: z.id, foe, name: name(foe), region: z.region, place: t(z.zone), level: z.level, state, roamZone: !!z.roam,
          when: safe(() => LZ.whenText(z), '') || '', progress: progress && progress.text ? { text: progress.text, have: progress.have, need: progress.need } : null,
          owned: !!safe(() => G.owns(foe), false), tries: safe(() => LZ.tries(z, foe), 0),
          team: savedTeam('zone:' + z.id),
          // able：这个区域有没有精英档（世界首领、标了 noElite 的没有）；ug：地下通道开了没有（游戏要它开了才显示精英）
          elite: C.ELITE && C.ELITE.ON ? { shown: !!safe(() => LZ.eliteShown(z), false), able: !z.wb && !z.noElite, ug: ugOpen, open: eliteOpen, next: eliteNext, best: safe(() => LZ.eliteBest(z.id), 0), tiers: (C.ELITE.TIERS || []).length, foe: safe(() => LZ.eliteFoe(z), foe) } : null,
        };
      });
      // 下一个要打的：第一个还没打败馆主的已解锁章节
      let next = null;
      for (const r of regions) {
        if (!r.open) continue;
        for (const c of r.chapters) if (!next && c.unlocked && c.gyms.some((g) => !g.beaten)) next = { kind: 'chapter', chapter: c.chapter, region: r.key };
        if (!next && r.league && r.league.unlocked && !r.league.done) next = { kind: 'league', region: r.key, chapters: r.league.chapters };
      }
      // 游走传说：解锁了、还没抓到的。存档里记着的位置已经过期时，这里（副本里）让游戏重新给它挑一章，标成 guess
      const roam = safe(() => {
        const RM = ns.Roaming;
        if (!RM || !RM.unlocked()) return [];
        const now = safe(() => G.time(), Date.now()), saved = (G.S.roam && G.S.roam.at) || {};
        const fresh = new Set(Object.keys(saved).filter((k) => saved[k] && saved[k].until > now).map(Number));
        const placed = safe(() => RM.update(now), []);
        const ids = ((C.ROAMING && C.ROAMING.GROUPS) || []).reduce((all, g) => all.concat(g.ids), []).filter((id) => safe(() => RM.free(id), false));
        return ids.map((id) => {
          const p = placed.find((x) => x.id === id);
          return { id, name: name(id), level: safe(() => RM.level(), C.MAX_LEVEL), ch: p ? p.ch : null, chapter: p ? t(S.CHAPTERS[p.ch].name) : '', until: p ? p.until : null,
            guess: !fresh.has(id), owned: !!safe(() => G.owns(id), false), catchRate: (C.ROAMING && C.ROAMING.CATCH) || 0 };
        });
      }, []);
      const team = (G.S.team || []).map((u) => G.getMon(u)).filter(Boolean).map(brief);
      const special59=[...(LZ?.MEGA_ZONES||[]),LZ?.get(493)].filter(Boolean).map(z=>({
        id:z.id,name:name(z.id),region:z.region,world:!!z.wb,
        tier:z.wb?0:safe(()=>ns.MegaRaid.nextStep?.(z.id),0)||Math.min(5,Math.max(1,safe(()=>LZ.eliteNext(z.id),1)||1)),
        complete:!z.wb&&ns.MegaRaid.nextStep?.(z.id)===0,
        staged:!!(z.mega&&ns.MegaRaid.nextStep),open:!!safe(()=>z.wb?ns.WorldBoss.catchable():ns.MegaRaid.isBoss(z.id),false)
      }));
      return { moves73:Object.fromEntries(Object.keys(ns.MOVES||{}).map(k=>[k,moveName(k)])),special59,regions, zones, roam, next, team, cap: safe(() => S.levelCap(adv), C.MAX_LEVEL), eliteTiers: (C.ELITE && C.ELITE.TIERS) || [], teamSize: TEAM(), unsealed: canOverride() };
    }
    function canOverride() {
      if (!LZ) return false;
      const d = Object.getOwnPropertyDescriptor(LZ, 'state');
      return !!d && !!d.writable;
    }
    /* 某种挑战用的是哪支队伍（没单独编队时退回冒险队伍） */
    function teamFor(spec) {
      const key = spec.kind === 'zone' ? 'zone:' + spec.id : spec.kind === 'eliteLeague' ? 'league:' + spec.region : null;
      let ids=plannedTeam(key).slice();
      if((spec.kind==='zone'&&spec.tier)||spec.kind==='eliteLeague')ids=G.eliteTeam(ids);
      return ids.map((u)=>G.getMon(u)).filter(Boolean).map(brief);
    }

    /* 把候选队伍放进存档副本里的工厂对局。只推进本地战斗，既不调用开局按钮，也不提交日挑战。 */
    function candyReplay(spec){
      const cr=ns.CandyRun,c=C.CANDY_RUN,ids=spec.uids||[],from=Math.max(1,Math.floor(spec.from||1));
      if(!cr.TYPES.includes(spec.type)||!ids.length||ids.length>c.TEAM||new Set(ids).size!==ids.length)
        throw Error('糖果工厂的属性或队伍无效。');
      const state=JSON.parse(need());
      const rng=seeded(spec.seed>>>0);
      booted.env.setRandom(rng);
      try{
        return G.sandbox(state,()=>{
          const team=ids.map(k=>G.getMon(k));
          if(team.some((m,i)=>!m||!cr.allowed(m)||!state.mons.includes(m)||team.slice(0,i).some(x=>G.teamApart(m,x)||G.beingOf(m)===G.beingOf(x))))
            throw Error('队员重复、互斥或暂时不可用。');
          const adv=A.ensure();
          clearRuns(adv);adv.loops=[];adv.paused=false;state.road=null;
          const st=cr.state(),startDay=spec.day||cr.dayKey();
          const run={day:startDay,type:spec.type,from,floor:from,ms:0,at:G.time(),got:{},skipPaid:from===1,
            mons:team.map(m=>({uid:'c:'+m.uid,src:m.uid,id:m.id,level:Math.min(C.MAX_LEVEL,m.level),xp:0,
              shiny:!!m.shiny,rank:G.rankOf(m),taste:m.taste,ban:m.ban?.slice()}))};
          st.run=run;
          if(!A.startTower(false,'candy'))throw Error('尚未解锁糖果工厂。');
          let count=0,loss=false,knockouts=[],last=from;
          while(adv.tower&&count<10000){
            const events=A.step();count++;
            const pos=run.floor;
            if(pos>last){last=pos;knockouts=[];}
            for(const e of events){
              if(e.type==='defeat'||e.type==='noTeam')loss=true;
              if(e.type==='allyKo'&&e.uid)knockouts.push(e.uid);
            }
          }
          if(adv.tower||!st.last||st.last.day!==startDay)throw Error('工厂模拟未正常结束。');
          return {floors:st.last.floor,got:st.last.got||{},steps:count,lost:loss,ko:knockouts};
        });
      }finally{booted.env.setRandom(null);}
    }


    return {reset,candyReplay,eliteDrafts,runOnce, summarize, optimizer, legalTeam, best, timeCmp, verdictT, paired, verdict, overview, teamFor, brief: (uid) => { const m = G.getMon(uid); return m ? brief(m) : null; } };
  }

  return { createBattles };
});
