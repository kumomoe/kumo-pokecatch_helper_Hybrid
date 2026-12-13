(() => {
  'use strict';
  const DEFAULT_WS = 'wss://ws.dungeon-lab.cn/';

  function makeFrames(config, count, offset) {
    return Array.from({ length: count }, (_, index) =>
      Array.from(window.SpiderCoyote.packet(config, index).slice(offset, offset + 8),
        byte => byte.toString(16).padStart(2, '0')).join('')
    );
  }

  function open(notify, wsBase = DEFAULT_WS) {
    const base = String(wsBase || DEFAULT_WS).trim().replace(/\/+$/, '') + '/';
    const socket = new WebSocket(base);
    let clientId = '', targetId = '', linked = false, limits = null;
    let heartbeatTimer = null, burstTimer = null, ambientTimer = null;
    let burstReject = null, burstResolve = null, closed = false;

    const sendRaw = data => {
      if (socket.readyState !== WebSocket.OPEN) throw Error('官方中转连接已断开。');
      socket.send(JSON.stringify(data));
    };
    const sendMsg = message => {
      if (!linked || !clientId || !targetId) return;
      sendRaw({ type: 'msg', clientId, targetId, message });
    };

    const connectTimer = setTimeout(() => {
      if (!clientId) {
        notify({ error: '连接官方中转服务器超时，请检查网络。' });
        socket.close();
      }
    }, 8000);

    function stopTimers() {
      clearTimeout(burstTimer); burstTimer = null;
      clearTimeout(ambientTimer); ambientTimer = null;
      if (burstReject) {
        const rej = burstReject;
        burstReject = burstResolve = null;
        rej(Error('输出已中断。'));
      }
    }

    function zeroStrength() {
      if (!linked) return;
      try {
        sendMsg('clear-1');
        sendMsg('clear-2');
        sendMsg('strength-1+2+0');
        sendMsg('strength-2+2+0');
      } catch {}
    }

    socket.onopen = () => {
      notify({ status: '已连上官方中转服，正在生成二维码…' });
    };

    socket.onmessage = event => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      if (!data) return;

      if (data.type === 'bind') {
        if (data.message === 'targetId' && data.clientId) {
          clearTimeout(connectTimer);
          clientId = data.clientId;
          const qrText = 'https://www.dungeon-lab.com/app-download.php#DGLAB-SOCKET#' + base + clientId;
          notify({ session: { id: clientId, qrText } });
          clearInterval(heartbeatTimer);
          heartbeatTimer = setInterval(() => {
            if (socket.readyState === WebSocket.OPEN && clientId) {
              try { sendRaw({ type: 'heartbeat', clientId, targetId: targetId || '', message: '200' }); } catch {}
            }
          }, 20000);
          return;
        }
        if (data.message === '200' && data.targetId) {
          targetId = data.targetId;
          linked = true;
          try { sendMsg('clear-1'); sendMsg('clear-2'); } catch {}
          notify({ connected: true, ready: !!limits, limits });
          return;
        }
        if (data.message === '400' || data.message === '401' || data.message === '402' || data.message === '403') {
          notify({ error: 'App 绑定失败（错误码 ' + data.message + '），请重新生成二维码。' });
          return;
        }
      } else if (data.type === 'break') {
        stopTimers();
        linked = false;
        targetId = '';
        limits = null;
        notify({ connected: false, ready: false, error: '手机 App 已断开连接。' });
      } else if (data.type === 'msg' && typeof data.message === 'string') {
        const m = /^strength-(\d{1,3})\+(\d{1,3})\+(\d{1,3})\+(\d{1,3})$/.exec(data.message);
        if (m) {
          const [, , , la, lb] = m.map(Number);
          limits = [la, lb];
          notify({ connected: linked, ready: linked && !!limits, limits });
        }
      } else if (data.type === 'error') {
        notify({ error: data.message || '中转服务器返回错误。' });
      }
    };

    socket.onerror = () => {
      if (!closed) notify({ error: '无法连接到官方中转服务器（wss://ws.dungeon-lab.cn/）。' });
    };

    socket.onclose = () => {
      closed = true;
      clearTimeout(connectTimer);
      clearInterval(heartbeatTimer);
      stopTimers();
      linked = false;
      limits = null;
      notify({ closed: true });
    };

    return {
      get connected() { return linked; },
      get ready() { return linked && !!limits; },
      get limits() { return limits; },
      stopOutput() {
        stopTimers();
        zeroStrength();
      },
      close() {
        closed = true;
        clearTimeout(connectTimer);
        clearInterval(heartbeatTimer);
        stopTimers();
        zeroStrength();
        try { socket.close(); } catch {}
      },
      play(config) {
        if (!linked || !limits) return Promise.reject(Error('请先扫码连接官方 App 并等待设备同步强度上限。'));
        stopTimers();
        const reqA = Math.min(config.strength, limits[0]);
        const reqB = config.channel.includes('B') ? Math.min(config.strengthB ?? config.strength, limits[1]) : 0;
        if (!reqA && !reqB) return Promise.resolve();
        const frameCount = Math.max(1, Math.round(config.durationMs / 100));
        const framesA = makeFrames(config, frameCount, 4);
        const framesB = makeFrames(config, frameCount, 12);
        try {
          sendMsg('clear-1');
          sendMsg('clear-2');
          sendMsg('strength-1+2+' + reqA);
          sendMsg('strength-2+2+' + reqB);
        } catch (err) {
          return Promise.reject(err);
        }
        return new Promise((resolve, reject) => {
          burstResolve = resolve;
          burstReject = reject;
          let index = 0;
          const started = performance.now();
          function tick() {
            if (!linked || closed) {
              burstReject = burstResolve = null;
              reject(Error('App 连接已断开。'));
              return;
            }
            if (index >= frameCount) {
              burstTimer = null;
              burstReject = burstResolve = null;
              resolve();
              return;
            }
            const next = Math.min(index + 4, frameCount);
            try {
              if (reqA > 0) sendMsg('pulse-A:' + JSON.stringify(framesA.slice(index, next)));
              if (reqB > 0) sendMsg('pulse-B:' + JSON.stringify(framesB.slice(index, next)));
            } catch (err) {
              burstTimer = null;
              burstReject = burstResolve = null;
              reject(err);
              return;
            }
            index = next;
            burstTimer = setTimeout(tick, Math.max(40, started + index * 100 - performance.now()));
          }
          tick();
        });
      },
      startAmbient(config) {
        if (!linked || !limits) return;
        clearTimeout(ambientTimer);
        ambientTimer = null;
        const reqA = Math.min(config.strength, limits[0]);
        const reqB = config.channel.includes('B') ? Math.min(config.strengthB ?? config.strength, limits[1]) : 0;
        if (!reqA && !reqB) { zeroStrength(); return; }
        try {
          sendMsg('clear-1');
          sendMsg('clear-2');
          sendMsg('strength-1+2+' + reqA);
          sendMsg('strength-2+2+' + reqB);
        } catch { return; }
        let frame = 0;
        function feed() {
          if (!linked || closed) { ambientTimer = null; return; }
          const chunkA = [], chunkB = [];
          for (let i = 0; i < 5; i++) {
            const pkt = window.SpiderCoyote.packet(config, frame++);
            chunkA.push(Array.from(pkt.slice(4, 12), b => b.toString(16).padStart(2, '0')).join(''));
            chunkB.push(Array.from(pkt.slice(12, 20), b => b.toString(16).padStart(2, '0')).join(''));
          }
          try {
            if (reqA > 0) sendMsg('pulse-A:' + JSON.stringify(chunkA));
            if (reqB > 0) sendMsg('pulse-B:' + JSON.stringify(chunkB));
          } catch { ambientTimer = null; return; }
          ambientTimer = setTimeout(feed, 440);
        }
        feed();
      },
      stopAmbient() {
        clearTimeout(ambientTimer);
        ambientTimer = null;
        zeroStrength();
      }
    };
  }

  window.SpiderCoyoteWS = { open, DEFAULT_WS };
})();
