/**
 * 承载 C++20 WebAssembly 战斗与配队引擎的后台 Worker 线程。
 */

import initPokecatchEngine from "../wasm/pokecatch_engine.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let wasmReadyPromise = null;
let wasmInstance = null;
let preloadedWasmModule = null;
let preloadedGameDataBytes = null;

function applyInitPayload(payload) {
  if (!payload || typeof payload !== "object") return;
  if (payload.wasmModule) {
    preloadedWasmModule = payload.wasmModule;
  }
  if (payload.gameDataBytes) {
    preloadedGameDataBytes =
      payload.gameDataBytes instanceof Uint8Array
        ? payload.gameDataBytes
        : new Uint8Array(payload.gameDataBytes);
  }
}

function readResultJson(wasm) {
  const ptr = wasm._wasm_result_ptr();
  const len = wasm._wasm_result_len();
  // 每次调用返回后重新读取 wasm.HEAPU8（内存增长会使旧视图失效）
  const str = decoder.decode(wasm.HEAPU8.subarray(ptr, ptr + len));
  return JSON.parse(str);
}

async function ensureInitialized() {
  if (wasmInstance) return wasmInstance;
  if (!wasmReadyPromise) {
    wasmReadyPromise = (async () => {
      let rejectInstantiation;
      const instantiationErrorPromise = new Promise((_, reject) => {
        rejectInstantiation = reject;
      });
      const modOpt =
        preloadedWasmModule instanceof WebAssembly.Module
          ? {
              instantiateWasm(imports, successCallback) {
                WebAssembly.instantiate(preloadedWasmModule, imports)
                  .then((inst) => {
                    successCallback(inst, preloadedWasmModule);
                  })
                  .catch((err) => {
                    rejectInstantiation(err);
                  });
                return {};
              },
            }
          : undefined;
      const wasm = modOpt
        ? await Promise.race([initPokecatchEngine(modOpt), instantiationErrorPromise])
        : await initPokecatchEngine();
      let rawBytes = preloadedGameDataBytes;
      if (!(rawBytes instanceof Uint8Array) || rawBytes.byteLength === 0) {
        const dataUrl = new URL("../data/game_data.json", import.meta.url);
        const res = await fetch(dataUrl);
        if (!res.ok) {
          throw new Error(`加载 game_data.json 失败 (HTTP ${res.status})`);
        }
        rawBytes = new Uint8Array(await res.arrayBuffer());
      }
      preloadedGameDataBytes = null;
      const bufPtr = wasm._malloc(rawBytes.length);
      if (!bufPtr) {
        throw new Error("加载游戏数据时引擎内存分配失败");
      }
      try {
        wasm.HEAPU8.set(rawBytes, bufPtr);
        const rc = wasm._wasm_init_game_data(bufPtr, rawBytes.length);
        if (rc !== 0) {
          const errObj = readResultJson(wasm);
          throw new Error(errObj?.error || "初始化引擎游戏数据失败");
        }
      } finally {
        wasm._free(bufPtr);
      }
      wasmInstance = wasm;
      return wasm;
    })().catch((err) => {
      wasmReadyPromise = null;
      throw err;
    });
  }
  return wasmReadyPromise;
}

self.addEventListener("message", async (ev) => {
  const { id, type, payload } = ev.data || {};
  if (type === "init" || type === "init_assets") {
    applyInitPayload(payload || ev.data);
    if (id !== undefined) {
      try {
        await ensureInitialized();
        self.postMessage({ id, ok: true, result: { ready: true } });
      } catch (err) {
        self.postMessage({ id, ok: false, error: String(err?.message || err) });
      }
    }
    return;
  }

  if (type === "ping") {
    applyInitPayload(payload);
    try {
      await ensureInitialized();
      self.postMessage({ id, ok: true, result: { ready: true } });
    } catch (err) {
      self.postMessage({ id, ok: false, error: String(err?.message || err) });
    }
    return;
  }

  if (type === "call") {
    try {
      const wasm = await ensureInitialized();
      const jsonBytes = encoder.encode(JSON.stringify(payload));
      const reqPtr = wasm._malloc(jsonBytes.length);
      if (!reqPtr) {
        throw new Error("请求参数内存分配失败");
      }
      let rc = 0;
      try {
        wasm.HEAPU8.set(jsonBytes, reqPtr);
        rc = wasm._wasm_call_json(reqPtr, jsonBytes.length);
      } finally {
        wasm._free(reqPtr);
      }
      const parsed = readResultJson(wasm);
      if (rc !== 0 || parsed?.error) {
        self.postMessage({ id, ok: false, error: parsed?.error || "引擎计算返回错误" });
      } else {
        self.postMessage({ id, ok: true, result: parsed });
      }
    } catch (err) {
      self.postMessage({ id, ok: false, error: String(err?.message || err) });
    }
    return;
  }

  self.postMessage({
    id,
    ok: false,
    error: `未知的后台请求类型：${String(type ?? "")}`,
  });
});
