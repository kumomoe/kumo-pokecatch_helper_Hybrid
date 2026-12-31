// 对战塔的模拟结果下面：培育屋里没上塔的强将，和带上它们大约能多打几层
(() => {
  'use strict';
  const make = (tag, text, className) => { const el = document.createElement(tag); if (text) el.textContent = text; if (className) el.className = className; return el; };

  window.SpiderTowerPen = async (card, { value, box, send }) => {
    const data = await send('mega-home-tower-pen');
    if (!data?.mons?.length || !card.isConnected) return;
    const { mons, sign } = data, line = make('div', '', 'tower-pen'), list = make('div', '', 'tower-pen-mons'), text = make('p'), go = make('button', '去培育屋');
    const say = tail => { text.textContent = `培育屋里有 ${mons.length} 只 ${data.level} 级以上的，没有上塔${tail}。`; };
    for (const mon of mons) {
      const item = make('span', '', 'tower-pen-mon');
      item.append(make('span', mon.name + ' ' + mon.level + ' 级' + (mon.rank ? ' ' + mon.rank + ' 阶' : '')));
      window.SpiderSprite?.(item, mon.id, mon.shiny);
      list.append(item);
    }
    go.type = 'button';
    go.onclick = () => void send('mega-home-go', { options: { id: 'pension' } });
    say('');
    line.append(text, list, go);
    card.append(line);
    // 同样的对手、同样的随机数，只多这几只，两次相减就是差距。算不出来就不写
    try {
      const more = await window.SpiderEliteLocalEngine.call('run', { mode: 'tower', autoSwitch: box.autoSwitch, bonus: box.bonus, mons: [...box.mons, ...mons] });
      const gain = more.summary.avgFloor - value.summary.avgFloor;
      say(gain >= 1 ? `，带上平均多打约 ${Math.round(gain)} 层` : '，带上也差不多');
      void send('mega-home-tower-pen-gain', { options: { sign, gain } });
    } catch {}
  };
})();
