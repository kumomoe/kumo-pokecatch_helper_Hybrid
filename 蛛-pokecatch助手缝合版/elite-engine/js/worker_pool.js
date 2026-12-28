/**
 * Web Worker 连接池，用于在后台线程并发执行配队计算与战斗模拟。
 */

const encoder = new TextEncoder();

export function resolveDefaultWorkerCount(hc = globalThis.navigator?.hardwareConcurrency) {
  const n = Number(hc);
  if (!Number.isFinite(n) || n <= 0) return 2;
  return n <= 2 ? 1 : n <= 4 ? 2 : 3;
}

export function buildSlimEngineDataBytes(rawGameData) {
  if (!rawGameData || typeof rawGameData !== "object") return null;
  const pokemon = Array.isArray(rawGameData.pokemon)
    ? rawGameData.pokemon.map((p) => ({
        id: p.id,
        num: p.num,
        base_id: p.base_id,
        single_group: p.single_group,
        key: p.key,
        name_fr: p.name_fr,
        types: p.types,
        stats: p.stats,
        legendary: p.legendary,
        mythical: p.mythical,
        unique: p.unique,
        baby: p.baby,
        is_mega: Boolean(p.is_mega),
        learnAll: p.learnAll || p.learn_all,
      }))
    : [];
  const slim = {
    type_chart: rawGameData.type_chart,
    config: rawGameData.config,
    weather: rawGameData.weather,
    status: rawGameData.status,
    moves: rawGameData.moves,
    forms: rawGameData.forms ? { list: rawGameData.forms.list } : undefined,
    pokemon,
    legend_zones: rawGameData.legend_zones,
    evolutions: rawGameData.evolutions ? { forward: rawGameData.evolutions.forward } : undefined,
    side_modes: rawGameData.side_modes
      ? {
          shiny_locked_ids: rawGameData.side_modes.shiny_locked_ids,
          mega_chapters: rawGameData.side_modes.mega_chapters,
        }
      : undefined,
  };
  return encoder.encode(JSON.stringify(slim));
}

// 闲置这么久就让后台线程退出，腾出内存；下次计算时会自动重新启动
const IDLE_MS = 120000;

export class EngineWorkerPool {
  constructor(maxWorkers, options = {}) {
    let resolvedMax = maxWorkers;
    let opts = options || {};
    if (maxWorkers && typeof maxWorkers === "object") {
      opts = maxWorkers;
      resolvedMax = opts.maxWorkers;
    }
    this.maxWorkers =
      Number.isFinite(Number(resolvedMax)) && Number(resolvedMax) >= 1
        ? Math.floor(Number(resolvedMax))
        : resolveDefaultWorkerCount();
    this.gameDataBytes = opts.gameDataBytes instanceof Uint8Array ? opts.gameDataBytes : null;
    this.wasmModule = opts.wasmModule || null;
    this.workers = [];
    this.nextMsgId = 1;
    this.idleTimer = 0;
  }

  _restIdle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.workers.every((slot) => slot.pending.size === 0)) this.cancelAll();
    }, IDLE_MS);
  }

  _removeSlot(slot, reason) {
    for (const [, entry] of slot.pending) {
      entry.reject(new Error(reason));
    }
    slot.pending.clear();
    slot.busy = false;
    try {
      slot.worker.terminate();
    } catch {
      // 忽略终止异常
    }
    const idx = this.workers.indexOf(slot);
    if (idx >= 0) {
      this.workers.splice(idx, 1);
    }
  }

  _spawnSlot() {
    const workerUrl = new URL("./worker.js", import.meta.url);
    const w = new Worker(workerUrl, { type: "module" });
    const slot = {
      worker: w,
      busy: false,
      pending: new Map(),
    };
    w.addEventListener("message", (ev) => {
      const { id, ok, result, error } = ev.data || {};
      const entry = slot.pending.get(id);
      if (!entry) return;
      slot.pending.delete(id);
      slot.busy = slot.pending.size > 0;
      if (!slot.busy) this._restIdle();
      if (ok) entry.resolve(result);
      else entry.reject(new Error(error || "后台计算失败"));
    });
    w.addEventListener("error", (ev) => {
      const msg = ev?.message || "后台计算线程运行异常";
      this._removeSlot(slot, msg);
    });
    w.addEventListener("messageerror", () => {
      this._removeSlot(slot, "后台计算线程消息解析失败");
    });
    this.workers.push(slot);
    if (this.gameDataBytes || this.wasmModule) {
      try {
        w.postMessage({
          type: "init",
          payload: {
            wasmModule: this.wasmModule,
            gameDataBytes: this.gameDataBytes,
          },
        });
      } catch {
        this.wasmModule = null;
        w.postMessage({
          type: "init",
          payload: {
            wasmModule: null,
            gameDataBytes: this.gameDataBytes,
          },
        });
      }
    }
    return slot;
  }

  warmup() {
    while (this.workers.length < this.maxWorkers) this._spawnSlot();
    return Promise.all(this.workers.map((slot) => this._sendToSlot(slot, "ping", null)));
  }

  _pickSlot() {
    const idle = this.workers.find((s) => !s.busy);
    if (idle) return idle;
    if (this.workers.length < this.maxWorkers) {
      return this._spawnSlot();
    }
    let best = this.workers[0];
    for (const s of this.workers) {
      if (s.pending.size < best.pending.size) best = s;
    }
    return best;
  }

  _sendToSlot(slot, type, payload) {
    const id = this.nextMsgId++;
    slot.busy = true;
    return new Promise((resolve, reject) => {
      slot.pending.set(id, { resolve, reject });
      slot.worker.postMessage({ id, type, payload });
    });
  }

  call(payload) {
    const slot = this._pickSlot();
    return this._sendToSlot(slot, "call", payload);
  }

  cancelAll(reason = "已取消计算") {
    clearTimeout(this.idleTimer);
    const slots = [...this.workers];
    this.workers.length = 0;
    for (const slot of slots) {
      for (const [, entry] of slot.pending) {
        const err = new Error(reason);
        err.cancelled = true;
        entry.reject(err);
      }
      slot.pending.clear();
      slot.busy = false;
      try {
        slot.worker.terminate();
      } catch {
        // 忽略终止异常
      }
    }
  }
}
