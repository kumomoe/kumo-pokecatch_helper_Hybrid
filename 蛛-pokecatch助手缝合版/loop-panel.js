(() => {
  'use strict';

  const REGIONS = [
    ['kanto', '关都'], ['johto', '城都'], ['hoenn', '丰缘'],
    ['sinnoh', '神奥'], ['unova', '合众'], ['kalos', '卡洛斯']
  ];
  const REGION_NAME = Object.fromEntries(REGIONS);
  const ZH = {"Badge Roche":"灰色徽章","Route 1":"1号道路","Route 2":"2号道路","Forêt de Jade":"常青森林","Badge Cascade":"蓝色徽章","Route 3":"3号道路","Mont Sélénite":"月见山","Route 4":"4号道路","Pont Pépite":"金球大桥","Badge Foudre":"橙色徽章","Route 5":"5号道路","Route 6":"6号道路","Route 11":"11号道路","Grotte Taupiqueur":"地鼠洞穴","Badge Prisme":"彩虹徽章","Route 9":"9号道路","Route 10":"10号道路","Route 8":"8号道路","Route 7":"7号道路","Badge Âme":"粉红徽章","Tour Pokémon":"宝可梦塔","Route 12-13":"12-13号道路","Route 14-15":"14-15号道路","Parc Safari":"狩猎地带","Badge Marais":"金色徽章","Piste Cyclable":"自行车道","Routes 7-8":"7-8号道路","Badge Volcan":"深红徽章","Routes 19-20":"19-20号道路","Îles Écume":"双子岛","Manoir Pokémon":"宝可梦屋","Badge Terre":"绿色徽章","Route 21":"21号道路","Route 22":"22号道路","Route Victoire":"冠军之路","Route 23":"23号道路","Conseil 4 : Olga":"四天王：科拿","Conseil 4 : Aldo":"四天王：希巴","Conseil 4 : Agatha":"四天王：菊子","Conseil 4 : Peter":"四天王：阿渡","Maître de la Ligue":"联盟冠军","Badge Zéphyr":"飞翼徽章","Route 29":"29号道路","Routes 30-31":"30-31号道路","Tour Chétiflor":"喇叭芽之塔","Badge Essaim":"昆虫徽章","Route 32":"32号道路","Ruines d'Alpha":"阿露福遗迹","Caves Jumelles":"连接洞窟","Route 33":"33号道路","Puits Ramoloss":"呆呆兽之井","Badge Plaine":"平原徽章","Bois aux Chênes":"桐树林","Route 34":"34号道路","Route 35":"35号道路","Badge Brume":"雾徽章","Parc Naturel":"自然公园","Route 36":"36号道路","Route 37":"37号道路","Tour Cendrée":"烧焦塔","Badge Choc":"冲击徽章","Route 38":"38号道路","Route 39":"39号道路","Routes 40-41":"40-41号道路","Badge Minéral":"钢铁徽章","Îles Tourbillon":"漩涡列岛","Phare d'Oliville":"浅葱灯塔","Lac Colère":"愤怒之湖","Route 42":"42号道路","Mont Creuset":"擂钵山","Route 43":"43号道路","Badge Glacier":"冰河徽章","Repaire Rocket":"火箭队基地","Repaire Rocket B2":"火箭队基地B2","Tour Radio":"广播塔","Sous-sol":"地下室","Badge Lever":"升龙徽章","Route 44":"44号道路","Route de Glace":"冰之小径","Routes 45-46":"45-46号道路","Antre du Dragon":"龙之洞","Route 26":"26号道路","Route 27":"27号道路","Conseil 4 : Clément":"四天王：一树","Conseil 4 : Koga":"四天王：阿桔","Conseil 4 : Marion":"四天王：梨花","Mont Argenté":"白银山","Route 28":"28号道路","Badge Roche (Hoenn)":"原石徽章","Route 101":"101号道路","Routes 102-103":"102-103号道路","Route 104":"104号道路","Bois Clémenti":"橙华森林","Badge Poing":"拳头徽章","Route 116":"116号道路","Tunnel Mérazon":"卡绿隧道","Routes 105-106":"105-106号道路","Grotte Granite":"石之洞窟","Badge Dynamo":"发电徽章","Routes 107-108":"107-108号道路","Route 109":"109号道路","Route 110":"110号道路","Badge Chaleur":"热量徽章","Route 117":"117号道路","Route 112":"112号道路","Chemin Ardent":"火焰小径","Route 113":"113号道路","Sentier Sinuroc":"凹凸山道","Mont Chimnée":"烟囱山","Route 114":"114号道路","Chutes Météore":"流星瀑布","Badge Balance":"平衡徽章","Désert de la Route 111":"111号道路沙漠","Tour Mirage":"幻影之塔","New Lavandia":"新紫堇","Badge Plume":"羽毛徽章","Route 118":"118号道路","Route 123":"123号道路","Route 119":"119号道路","Route 120":"120号道路","Mont Mémoria":"送神山","Route 121":"121号道路","Route 122":"122号道路","Sommet du Mont Mémoria":"送神山山顶","Planque Aqua":"海洋队基地","Badge Esprit":"心灵徽章","Route 124":"124号道路","Route 125":"125号道路","Grotte Tréfonds":"浅滩洞穴","Salle de glace":"冰之间","La crise":"危机","Planque Magma":"熔岩队基地","Route 128":"128号道路","Fonds marins":"海底","Caverne Fondmer":"海底洞窟","Badge Pluie":"雨滴徽章","Route 126":"126号道路","Grotte Origine":"觉醒祠堂","Route 127":"127号道路","Routes 129-131":"129-131号道路","Routes 132-134":"132-134号道路","Conseil 4 : Damien":"四天王：花月","Conseil 4 : Spectra":"四天王：芙蓉","Conseil 4 : Glacia":"四天王：波妮","Conseil 4 : Aragon":"四天王：源治","Badge Charbon":"煤炭徽章","Route 201":"201号道路","Lac Vérité":"心齐湖","Route 202":"202号道路","Route 203":"203号道路","Entrée de Charbourg":"黑金闸口","Mine de Charbourg":"黑金炭坑","Badge Forêt":"森林徽章","Route 204":"204号道路","Pré de Floraville":"花苑花田","Route 205 (sud)":"205号道路（南）","Les Éoliennes":"山谷发电厂","Forêt Vestigion":"百代森林","Vieux Château":"森之洋馆","Route 205 (est)":"205号道路（东）","Badge Fantôme":"遗迹徽章","Route 206":"206号道路","Grotte Revêche":"迷幻洞窟","Route 207":"207号道路","Mont Couronné":"天冠山","Route 208":"208号道路","Square Paisible":"互动广场","Badge Pavé":"铺石徽章","Route 209":"209号道路","Tour Perdue":"迷失塔","Ruines de Bonville":"随意遗迹","Route 210 (sud)":"210号道路（南）","Route 215":"215号道路","Badge Palustre":"湿地徽章","Route 214":"214号道路","Tunnel du Ruinemaniac":"遗迹迷隧道","Rive du Lac Courage":"立志湖畔","Route 213":"213号道路","Grand Marais":"大湿地","Route 212 (sud)":"212号道路（南）","Jardin Trophée":"自豪的后院","Route 212 (nord)":"212号道路（北）","Badge Mine":"矿山徽章","Route 210 (nord)":"210号道路（北）","Route 211":"211号道路","Mont Couronné (Route 211)":"天冠山（211号道路）","Route 218":"218号道路","Les Lacs":"三座湖","Rivage de l'Île de Fer":"钢铁岛海岸","Île de Fer":"钢铁岛","Lac Courage asséché":"干涸的立志湖","Badge Glaçon":"冰河徽章","Mont Couronné (Route 216)":"天冠山（216号道路）","Route 216":"216号道路","Route 217":"217号道路","Rive du Lac Savoir":"睿智湖畔","Lac Savoir":"睿智湖","QG Galaxie":"银河队基地","Monde Distorsion":"毁坏的世界","Mont Couronné enneigé":"积雪的天冠山","Source Adieu":"送行之泉","Badge Phare":"灯塔徽章","Route 219":"219号道路","Chenal 220":"220号水路","Route 221":"221号道路","Route 222":"222号道路","Chenal 223":"223号水路","Conseil 4 : Aaron":"四天王：阿柳","Conseil 4 : Terry":"四天王：菊野","Conseil 4 : Adrien":"四天王：大叶","Conseil 4 : Lucio":"四天王：悟松","Mont Abrupt":"严酷山","Route 225":"225号道路","Chenal 226":"226号水路","Route 227":"227号道路","Route 228":"228号道路","Badge Triple":"三元徽章","Vestiges du Rêve":"梦的遗址","Badge Basique":"基础徽章","Veine Souterraine":"泉源洞穴","Route 3 (est)":"3号道路（东）","Badge Élytre":"甲虫徽章","Forêt d'Empoigne":"矢车森林","Forêt d'Empoigne (est)":"矢车森林（东）","Château Enfoui":"古代城","Désert Délassant":"荒野名胜区","Badge Volt":"伏特徽章","Route 4 (nord)":"4号道路（北）","Route 16":"16号道路","Badge Sismique":"震动徽章","Pont Yoneuve":"帆巴吊桥","Hangar Frigorifique":"冷冻仓库","Badge Jet":"喷射徽章","Route 6 (nord)":"6号道路（北）","Grotte Électrolithe":"电气石洞穴","Grotte Parsemille":"吹寄洞穴","Badge Stalactite":"冰柱徽章","Tour des Cieux":"天堂之塔","Route 7 (nord)":"7号道路（北）","Mont Foré":"罗斯山","Tour Dragospire":"龙螺旋之塔","Tourbière Flocombe":"雪花湿地","Badge Mythe":"传说徽章","Route 9 (est)":"9号道路（东）","Conseil 4 : Anis":"四天王：婉龙","Conseil 4 : Pieris":"四天王：越橘","Conseil 4 : Percila":"四天王：嘉德丽雅","Conseil 4 : Kunz":"四天王：连武","Palais de N":"N的城堡","Grotte Cyclopéenne":"巨人洞窟","Pont du Hameau":"村庄桥","Route 12":"12号道路","Route 13":"13号道路","Baie Vaguelone":"涟漪湾","Route 14":"14号道路","Route 15":"15号道路","Forêt Blanche":"白森林","Bois des Illusions":"迷幻森林","Badge Coléoptère":"虫虫徽章","Forêt de Neuvartault":"白檀森林","Palais Chaydeuvre":"巴尔法姆香殿","Cave Connecterre":"串连地洞","Badge Mur":"岩壁徽章","Roche-sur-Gliffe":"古香镇","Grotte Étincelante":"闪耀洞窟","Relifac-le-Haut":"遥香市","Badge Lutte":"战斗徽章","Grotte Miroitante":"镜穴","Badge Végétal":"植物徽章","Baie Azur":"蔚蓝湾","Badge Tension":"电压徽章","Route 13 (nord)":"13号道路（北）","Badge Nymphe":"妖精徽章","Romant-sous-Bois":"香薰市","Badge Psychisme":"超能徽章","Hôtel Désolation":"荒废酒店","Caverne Gelée":"冰结洞窟","Route 17":"17号道路","Team Flare":"闪焰队","Badge Iceberg":"冰山徽章","Route 18":"18号道路","Route 19":"19号道路","Route 19 (ouest)":"19号道路（西）","Route 20":"20号道路","Village Pokémon":"宝可梦村","Route Victoire (sommet)":"冠军之路（山顶）","Conseil 4 : Malva":"四天王：帕琦拉","Conseil 4 : Narcisse":"四天王：志米","Conseil 4 : Thyméo":"四天王：雁铠","Conseil 4 : Dracéna":"四天王：朵拉塞娜","Après la Ligue":"打败联盟后","Safari des Amis":"朋友狩猎","Grotte Coda":"终结洞窟","Grotte Coda (fond)":"终结洞窟（深处）","Grotte":"岩山隧道","Centrale":"无人发电厂","Doublonville":"满金市","Sommet":"山顶","Épave":"废弃船","Éternara":"彩幽市","Ghetis":"魁奇思","Illumis":"密阿雷市","Yantreizh":"娑罗市","Mozheim":"映雪市"};
  const zh = name => ZH[name] || name;

  function setup(send) {
    const byId = id => document.getElementById(id);
    const module = byId('loop-module');
    const tabs = [...module.querySelectorAll('.loop-tab')];
    const customPane = byId('loop-custom-pane');
    const questPane = byId('loop-quest-pane');
    const rotomPane = byId('loop-rotom-pane');
    const rotomList = byId('loop-rotom-list');
    const rotomPlan = byId('loop-rotom-plan');
    const rotomStart = byId('loop-rotom-start');
    const rotomStop = byId('loop-rotom-stop');
    const regionSel = byId('loop-region');
    const chapterSel = byId('loop-chapter');
    const stepSel = byId('loop-step');
    const customStart = byId('loop-custom-start');
    const customStop = byId('loop-custom-stop');
    const questList = byId('loop-quest-list');
    const questPlan = byId('loop-quest-plan');
    const questAll = byId('loop-quest-all');
    const questClear = byId('loop-quest-clear');
    const questRefresh = byId('loop-quest-refresh');
    const questStart = byId('loop-quest-start');
    const questStop = byId('loop-quest-stop');
    const statusEl = byId('loop-status');
    const lootSummaryEl = byId('loop-loot-summary');
    const lootBodyEl = byId('loop-loot-body');
    const speciesById = new Map((window.SPECIES || []).map(([id, name]) => [Number(id), name]));
    let pollTimer = null;

    const chapters = (window.MegaSources?.chapters || []).filter(ch => (ch.steps || []).some(st => st.g > 0));
    const selectedQuests = new Set();
    let activeTab = 'custom';
    let lastState = null;
    let loading = false;

    function node(tag, text, className) {
      const el = document.createElement(tag);
      if (text !== undefined && text !== null) el.textContent = text;
      if (className) el.className = className;
      return el;
    }

    function setTab(tab) {
      activeTab = tab === 'quest' ? 'quest' : tab === 'rotom' ? 'rotom' : 'custom';
      for (const btn of tabs) btn.setAttribute('aria-pressed', String(btn.dataset.loopTab === activeTab));
      customPane.hidden = activeTab !== 'custom';
      questPane.hidden = activeTab !== 'quest';
      rotomPane.hidden = activeTab !== 'rotom';
    }
    for (const btn of tabs) btn.onclick = () => setTab(btn.dataset.loopTab);

    regionSel.replaceChildren(...REGIONS.map(([key, label]) => new Option(label, key)));

    function renderChapters() {
      const reg = regionSel.value || 'kanto';
      const unlocked = lastState?.unlocked ?? 999;
      const list = chapters.filter(ch => (ch.r || 'kanto') === reg);
      const prev = chapterSel.value;
      chapterSel.replaceChildren(...list.map(ch => {
        const lock = ch.i > unlocked ? '（未解锁）' : '';
        const opt = new Option((ch.i + 1) + '. ' + zh(ch.n) + lock, String(ch.i));
        opt.disabled = ch.i > unlocked;
        return opt;
      }));
      if ([...chapterSel.options].some(o => o.value === prev && !o.disabled)) chapterSel.value = prev;
      else {
        const firstEnabled = [...chapterSel.options].find(o => !o.disabled);
        if (firstEnabled) chapterSel.value = firstEnabled.value;
      }
      renderSteps();
    }

    function renderSteps() {
      const chIdx = Number(chapterSel.value);
      const ch = chapters.find(c => c.i === chIdx);
      const prev = stepSel.value;
      if (!ch) {
        stepSel.replaceChildren(new Option('暂无草丛', ''));
        return;
      }
      const opts = [];
      let seq = 0;
      for (const st of ch.steps || []) {
        const g = Math.max(0, Number(st.g) || 0);
        if (!g) continue;
        for (let k = 1; k <= g; k++) {
          seq++;
          const val = st.n + '|' + k;
          const text = seq + '. ' + zh(st.n) + (g > 1 ? ' (' + k + '/' + g + ')' : '');
          opts.push(new Option(text, val));
        }
      }
      if (!opts.length) opts.push(new Option('暂无草丛', ''));
      stepSel.replaceChildren(...opts);
      if ([...stepSel.options].some(o => o.value === prev)) stepSel.value = prev;
    }

    regionSel.onchange = renderChapters;
    chapterSel.onchange = renderSteps;

    function buildQuestPlan(quests) {
      const picked = quests.filter(q => selectedQuests.has(q.key) && !q.done);
      const byCh = new Map();
      for (const item of picked) {
        const r = item.route;
        if (!byCh.has(r.ch)) {
          byCh.set(r.ch, {
            ch: r.ch, zhCh: r.zhCh, region: item.region,
            stepName: r.stepName, zhStep: r.zhStep, stepIndex: r.stepIndex,
            unlocked: r.unlocked, names: [item.name], prereqIssues: item.prereqHint ? [item.name + '：' + item.prereqHint] : []
          });
        } else {
          const g = byCh.get(r.ch);
          g.names.push(item.name);
          if (item.prereqHint) g.prereqIssues.push(item.name + '：' + item.prereqHint);
          if (r.stepIndex > g.stepIndex) {
            g.stepIndex = r.stepIndex;
            g.stepName = r.stepName;
            g.zhStep = r.zhStep;
          }
        }
      }
      return [...byCh.values()].sort((a, b) => (Number(b.unlocked) - Number(a.unlocked)) || (a.stepIndex - b.stepIndex) || (a.ch - b.ch));
    }

    function renderQuestPlan() {
      const quests = lastState?.quests || [];
      const plan = buildQuestPlan(quests);
      if (!plan.length) {
        questPlan.replaceChildren(node('p', '勾选上方未完成的任务道具后，自动规划并合并同章节最优刷取路线。', 'loop-plan-empty'));
        questStart.disabled = !lastState?.connected || !!lastState?.execution?.running;
        return;
      }
      const frag = document.createDocumentFragment();
      frag.append(node('strong', '最优路线规划（共 ' + plan.length + ' 条，同章自动合并）', 'loop-plan-title'));
      const ol = document.createElement('ol');
      ol.className = 'loop-plan-list';
      for (const route of plan) {
        const li = document.createElement('li');
        const regZh = REGION_NAME[route.region] || route.region;
        li.append(node('span', regZh + ' · ' + route.zhCh + ' → ' + route.zhStep + '（刷：' + route.names.join('、') + '）'));
        if (!route.unlocked) li.append(node('small', ' 章节未解锁，将跳过', 'loop-warn'));
        else if (route.prereqIssues.length) li.append(node('small', ' 提示：' + route.prereqIssues.join('；'), 'loop-warn'));
        ol.append(li);
      }
      frag.append(ol);
      questPlan.replaceChildren(frag);
      const runnable = plan.some(r => r.unlocked);
      questStart.disabled = !runnable || !lastState?.connected || !!lastState?.execution?.running;
    }

    function renderQuests() {
      const quests = lastState?.quests || [];
      if (!quests.length) {
        questList.replaceChildren(node('p', '等待游戏载入后读取 Boss 任务道具进度…', 'loop-plan-empty'));
        renderQuestPlan();
        return;
      }
      const frag = document.createDocumentFragment();
      for (const item of quests) {
        const label = document.createElement('label');
        label.className = 'loop-quest-item' + (item.done ? ' is-done' : '') + (!item.prereqOk && !item.done ? ' is-locked' : '');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !item.done && selectedQuests.has(item.key);
        cb.disabled = item.done || !!lastState?.execution?.running;
        cb.onchange = () => {
          if (cb.checked) selectedQuests.add(item.key);
          else selectedQuests.delete(item.key);
          renderQuestPlan();
        };
        const info = node('div', '', 'loop-quest-info');
        const top = node('div', '', 'loop-quest-top');
        top.append(
          node('strong', item.name),
          node('span', item.boss, 'loop-quest-boss'),
          node('span', item.done ? '已完成' : (item.have + ' / ' + item.need), 'loop-quest-badge' + (item.done ? ' is-done' : ''))
        );
        const sub = node('small', item.prereqHint && !item.done ? ('前置未满：' + item.prereqHint + ' · ' + item.note) : (item.note + ' · 掉率 ' + item.rate), 'loop-quest-note');
        info.append(top, sub);
        label.append(cb, info);
        frag.append(label);
      }
      questList.replaceChildren(frag);
      renderQuestPlan();
    }

    function renderRotom() {
      if (!rotomList || !rotomPlan) return;
      const items = lastState?.rotom || [];
      const running = !!lastState?.execution?.running;
      if (!items.length) {
        rotomList.replaceChildren(node('p', '等待游戏载入后自动检测洛托姆各变体进度与当前天气…', 'loop-plan-empty'));
        rotomPlan.replaceChildren();
        rotomStart.disabled = true;
        return;
      }
      const frag = document.createDocumentFragment();
      for (const item of items) {
        const row = node('div', '', 'loop-quest-item' + (item.done ? ' is-done' : '') + (!item.ready && !item.done ? ' is-locked' : ''));
        const info = node('div', '', 'loop-quest-info');
        const top = node('div', '', 'loop-quest-top');
        const badgeText = item.done ? '已捕获' : item.ready ? '当前可刷' : item.reason;
        top.append(
          node('strong', item.name),
          node('span', item.where, 'loop-quest-boss'),
          node('span', badgeText, 'loop-quest-badge' + (item.done ? ' is-done' : ''))
        );
        info.append(top, node('small', '条件：' + item.cond, 'loop-quest-note'));
        row.append(info);
        frag.append(row);
      }
      rotomList.replaceChildren(frag);
      const runnable = items.filter(x => !x.done && x.ready);
      const allDone = items.every(x => x.done);
      if (allDone) {
        rotomPlan.replaceChildren(node('p', '全部 6 种洛托姆形态均已收集完成！', 'loop-plan-empty'));
      } else if (runnable.length) {
        const ol = document.createElement('ol');
        ol.className = 'loop-plan-list';
        for (const r of runnable) ol.append(node('li', r.name + ' · ' + r.where + '（' + r.cond + '）'));
        rotomPlan.replaceChildren(node('strong', '当前最优捕捉顺序（共 ' + runnable.length + ' 只就绪）', 'loop-plan-title'), ol);
      } else {
        rotomPlan.replaceChildren(node('p', '当前时段或天气下暂无可刷的未捕获洛托姆变体，等待天气或昼夜切换后即可开刷。', 'loop-plan-empty'));
      }
      rotomStart.disabled = !lastState?.connected || running || !runnable.length;
    }

    function renderLoot(loot) {
      if (!lootBodyEl || !lootSummaryEl) return;
      if (!loot) {
        lootSummaryEl.textContent = '开启循环后自动统计';
        lootBodyEl.replaceChildren(node('p', '暂无战利品记录。', 'loop-loot-empty'));
        return;
      }
      const items = loot.items || [];
      const mons = loot.mons || [];
      const money = Number(loot.money) || 0;
      const itemTotal = items.reduce((s, it) => s + (Number(it.count) || 0), 0);
      const shinyCount = mons.filter(m => m.shiny).length;
      const parts = [];
      if (money > 0) parts.push('+₽' + money.toLocaleString());
      if (itemTotal > 0) parts.push('道具 ' + itemTotal + ' 个');
      if (mons.length > 0) parts.push('捕获 ' + mons.length + ' 只' + (shinyCount ? '（含异色 ' + shinyCount + '）' : ''));
      lootSummaryEl.textContent = parts.length ? parts.join(' · ') : (loot.active ? '统计中…' : '本轮暂无新增战利品');

      const frag = document.createDocumentFragment();
      if (money > 0) frag.append(node('span', '+₽ ' + money.toLocaleString(), 'loop-loot-chip is-money'));
      for (const m of mons) {
        const name = m.name || ('#' + m.id);
        frag.append(node('span', (m.shiny ? '✦ 异色 ' : '') + name + ' Lv.' + m.level, 'loop-loot-chip ' + (m.shiny ? 'is-shiny' : 'is-mon')));
      }
      for (const it of items) {
        frag.append(node('span', it.name + ' ×' + it.count, 'loop-loot-chip'));
      }
      if (!frag.childNodes.length) {
        frag.append(node('p', loot.active ? '等待本轮掉落道具或捕获精灵…' : '本轮未获得新道具或精灵。', 'loop-loot-empty'));
      }
      lootBodyEl.replaceChildren(frag);
    }

    function applyState(state) {
      lastState = state || null;
      const exec = state?.execution || {};
      const running = !!exec.running;
      const connected = !!state?.connected;
      statusEl.textContent = connected
        ? (exec.message || '待机')
        : '请先打开游戏页并等待载入完成。';
      customStart.disabled = !connected || running || !stepSel.value;
      customStop.hidden = !running;
      questStop.hidden = !running;
      if (rotomStop) rotomStop.hidden = !running;
      regionSel.disabled = running;
      chapterSel.disabled = running;
      stepSel.disabled = running;
      questAll.disabled = running || !connected;
      questClear.disabled = running || !connected;
      renderChapters();
      renderQuests();
      renderRotom();
      renderLoot(state?.loot);
      clearInterval(pollTimer);
      pollTimer = null;
      if (running) {
        pollTimer = setInterval(() => {
          if (!module.hidden && !loading) void refresh();
        }, 2500);
      }
    }

    async function refresh() {
      if (module.hidden || loading) return;
      loading = true;
      try {
        const state = await send('mega-loop-status');
        applyState(state);
      } finally {
        loading = false;
      }
    }

    customStart.onclick = async () => {
      const chIdx = Number(chapterSel.value);
      const ch = chapters.find(c => c.i === chIdx);
      const raw = stepSel.value || '';
      const sep = raw.lastIndexOf('|');
      const stepName = sep > 0 ? raw.slice(0, sep) : raw;
      const bushIndex = sep > 0 ? Math.max(1, Number(raw.slice(sep + 1)) || 1) : 0;
      if (!ch || !stepName) return;
      const optText = stepSel.selectedOptions?.[0]?.textContent || zh(stepName);
      const label = zh(ch.n) + ' → ' + optText;
      const state = await send('mega-loop-start', { mode: 'custom', chapter: chIdx, stepName, bushIndex, label });
      applyState(state);
    };
    if (rotomStart) {
      rotomStart.onclick = async () => {
        const state = await send('mega-loop-start', { mode: 'rotom' });
        applyState(state);
      };
    }
    questStart.onclick = async () => {
      const keys = [...selectedQuests];
      if (!keys.length) return;
      const state = await send('mega-loop-start', { mode: 'quest', keys });
      applyState(state);
    };
    const stopHandler = async () => {
      const state = await send('mega-loop-stop');
      applyState(state);
    };
    customStop.onclick = stopHandler;
    questStop.onclick = stopHandler;
    if (rotomStop) rotomStop.onclick = stopHandler;

    questAll.onclick = () => {
      for (const q of lastState?.quests || []) {
        if (!q.done && q.route?.unlocked) selectedQuests.add(q.key);
      }
      renderQuests();
    };
    questClear.onclick = () => {
      selectedQuests.clear();
      renderQuests();
    };
    questRefresh.onclick = () => void refresh();

    setTab('custom');
    renderChapters();
    return { refresh };
  }

  window.SpiderLoopPanel = { setup };
})();
