import type { AppSettings, Deck, DeckMeta } from "@/types";
import type { Palette } from "@/design/palettes";
import { PROVIDER_PRESETS } from "@/types/llm";
import { DEFAULT_DESIGN } from "@/types/design";
import { getSecretStore, secretKey } from "./secret-store";
import { parseStoredDeck } from "./storage/deck-parse";
import { CURRENT_DECK_VERSION } from "./storage/deck-schema";

const CURRENT_SETTINGS_VERSION = 1;

// 动态检测是否在 Tauri 环境中
const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let invoke:
  (<T>(cmd: string, args?: Record<string, unknown>) => Promise<T>) | null =
  null;
let dataDir: string | null = null;

type InvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

async function getInvoke(): Promise<InvokeFn | null> {
  if (!isTauri) return null;
  if (invoke) return invoke;
  const mod = await import("@tauri-apps/api/core");
  invoke = mod.invoke as InvokeFn;
  return invoke;
}

async function getDataDir(): Promise<string> {
  if (dataDir) return dataDir;
  if (!isTauri) {
    dataDir = "ppt-agent-data";
    return dataDir;
  }
  const inv = await getInvoke();
  if (!inv) {
    dataDir = "ppt-agent-data";
    return dataDir;
  }
  dataDir = await inv<string>("app_data_dir");
  return dataDir;
}

// ---- Tauri fs 路径 ----
async function readText(path: string): Promise<string | null> {
  const inv = await getInvoke();
  if (!inv) {
    return localStorage.getItem(path);
  }
  try {
    return await inv<string>("read_text_file", { path });
  } catch {
    return null;
  }
}

async function writeText(path: string, content: string): Promise<void> {
  const inv = await getInvoke();
  if (!inv) {
    localStorage.setItem(path, content);
    return;
  }
  // 内部持久化（decks/settings/index/palettes）必须走 scoped 版本：
  // Rust 侧强制校验目标在应用数据目录内，webview 一旦被注入脚本也无法借此
  // 覆写 ~/.zshrc 等目录外文件。用户显式授权的导出仍走 write_text_file。
  await inv<void>("write_text_file_scoped", { path, content });
}

async function joinPath(...segments: string[]): Promise<string> {
  if (!isTauri) return segments.join("/");
  const mod = await import("@tauri-apps/api/path");
  return mod.join(...segments);
}

// ---- 公共 API ----

/** 剥离所有 provider 的 apiKey 与图片/研究密钥（密钥不落盘） */
function stripApiKeys(settings: AppSettings): AppSettings {
  const persisted: AppSettings = {
    ...settings,
    pexelsApiKey: "",
    tavilyApiKey: "",
    providers: {} as AppSettings["providers"],
  };
  for (const id of Object.keys(settings.providers) as string[]) {
    const { apiKey, ...rest } = settings.providers[id];
    persisted.providers[id] = { ...rest, apiKey: "" };
  }
  return persisted;
}

/** 非 provider 的密钥字段：与 SecretStore 槽位的映射（密钥不落盘） */
const EXTRA_SECRET_FIELDS: Array<{
  field: "pexelsApiKey" | "tavilyApiKey";
  scope: "image" | "research";
  id: string;
}> = [
  { field: "pexelsApiKey", scope: "image", id: "pexels" },
  { field: "tavilyApiKey", scope: "research", id: "tavily" },
];

/**
 * 从 SecretStore 读取 provider/image/research 的 apiKey 并合并回内存 settings；
 * 旧版明文存于 settings.json 的密钥同时迁移进 SecretStore，
 * 返回是否有明文被迁移（迁移后应立即剥离重写落盘，避免明文滞留磁盘）。
 */
async function hydrateSecrets(settings: AppSettings): Promise<boolean> {
  const store = getSecretStore();
  let migrated = false;
  const providerIds = Object.keys(settings.providers) as string[];
  for (const id of providerIds) {
    const cfg = settings.providers[id];
    if (cfg.apiKey) {
      // 旧版明文残留 → 迁移入密钥存储
      try {
        await store.set(secretKey("provider", id), cfg.apiKey);
        migrated = true;
      } catch (e) {
        console.warn(`迁移 ${id} apiKey 到密钥存储失败：`, e);
      }
    } else {
      try {
        const stored = await store.get(secretKey("provider", id));
        if (stored) cfg.apiKey = stored;
      } catch (e) {
        console.warn(`读取 ${id} apiKey 失败：`, e);
      }
    }
  }
  for (const { field, scope, id } of EXTRA_SECRET_FIELDS) {
    const value = settings[field];
    if (value) {
      try {
        await store.set(secretKey(scope, id), value);
        migrated = true;
      } catch (e) {
        console.warn(`迁移 ${field} 到密钥存储失败：`, e);
      }
    } else {
      try {
        const stored = await store.get(secretKey(scope, id));
        if (stored) settings[field] = stored;
      } catch (e) {
        console.warn(`读取 ${field} 失败：`, e);
      }
    }
  }
  return migrated;
}

export async function loadSettings(): Promise<AppSettings | null> {
  const dir = await getDataDir();
  const path = await joinPath(dir, "settings.json");
  const raw = await readText(path);
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as AppSettings;
    if (!saved.version) saved.version = CURRENT_SETTINGS_VERSION;
    if (!saved.lang) saved.lang = "zh";
    if (!saved.theme) saved.theme = "system";
    // 合并新预设（兼容旧版本）
    for (const id of Object.keys(
      PROVIDER_PRESETS,
    ) as (keyof typeof PROVIDER_PRESETS)[]) {
      if (!saved.providers[id]) {
        saved.providers[id] = {
          ...PROVIDER_PRESETS[id],
          apiKey: "",
          enabled: false,
        };
      }
    }
    // 移除已下线的内置 provider（如 qwen/zhipu），并清除其密钥残留
    // （旧版 custom 由下方迁移逻辑单独处理，不在此删除）
    const staleIds = Object.keys(saved.providers).filter(
      (id) =>
        !(id in PROVIDER_PRESETS) &&
        !id.startsWith("custom-") &&
        id !== "custom",
    );
    if (staleIds.length > 0) {
      const store = getSecretStore();
      for (const id of staleIds) {
        delete saved.providers[id];
        try {
          await store.delete(secretKey("provider", id));
        } catch (e) {
          console.warn(`清除 ${id} 密钥失败：`, e);
        }
      }
      if (staleIds.includes(saved.activeProvider as string)) {
        saved.activeProvider = "deepseek";
      }
    }
    // 旧版内置「自定义」provider → 迁移为 custom- 列表项（含密钥存储 key）
    const legacyCustom = saved.providers["custom"];
    if (legacyCustom) {
      delete saved.providers["custom"];
      const hasContent =
        legacyCustom.baseUrl || legacyCustom.model || legacyCustom.apiKey;
      if (hasContent && !saved.providers["custom-legacy"]) {
        saved.providers["custom-legacy"] = {
          ...legacyCustom,
          id: "custom-legacy",
        };
        if ((saved.activeProvider as string) === "custom") {
          saved.activeProvider = "custom-legacy";
        }
        try {
          const store = getSecretStore();
          const stored = await store.get(secretKey("provider", "custom"));
          if (stored) {
            await store.set(secretKey("provider", "custom-legacy"), stored);
          }
        } catch (e) {
          console.warn("迁移 custom provider 密钥失败：", e);
        }
      } else if ((saved.activeProvider as string) === "custom") {
        saved.activeProvider = "deepseek";
      }
    }
    // 迁移时发现明文：立即剥离重写，避免 apiKey 滞留 settings.json 磁盘明文
    const migrated = await hydrateSecrets(saved);
    if (migrated) {
      try {
        await writeText(path, JSON.stringify(stripApiKeys(saved), null, 2));
      } catch (e) {
        console.warn("迁移后重写剥离 apiKey 的 settings.json 失败：", e);
      }
    }
    return saved;
  } catch {
    return null;
  }
}

export interface SaveSettingsReport {
  /** 首个密钥存储写失败的描述；null 表示密钥全部写成功或本就为空 */
  keychainError: string | null;
}

export async function saveSettings(
  settings: AppSettings,
): Promise<SaveSettingsReport> {
  const store = getSecretStore();
  const dir = await getDataDir();
  let keychainError: string | null = null;

  // 剥离 apiKey：非敏感配置落盘，密钥单独进 SecretStore（空值则清除残留）
  for (const id of Object.keys(settings.providers) as string[]) {
    const apiKey = settings.providers[id].apiKey;
    try {
      if (apiKey) {
        await store.set(secretKey("provider", id), apiKey);
      } else {
        await store.delete(secretKey("provider", id));
      }
    } catch (e) {
      console.warn(`保存 ${id} apiKey 到密钥存储失败：`, e);
      keychainError ??= String(e);
    }
  }

  // 图片/研究密钥同样只进 SecretStore，不随 settings.json 落盘
  for (const { field, scope, id } of EXTRA_SECRET_FIELDS) {
    const value = settings[field];
    try {
      if (value) {
        await store.set(secretKey(scope, id), value);
      } else {
        await store.delete(secretKey(scope, id));
      }
    } catch (e) {
      console.warn(`保存 ${field} 到密钥存储失败：`, e);
      keychainError ??= String(e);
    }
  }

  const persisted = stripApiKeys(settings);
  const path = await joinPath(dir, "settings.json");
  await writeText(path, JSON.stringify(persisted, null, 2));
  return { keychainError };
}

export async function loadDeck(id: string): Promise<Deck | null> {
  const result = await loadDeckDetailed(id);
  return result.deck;
}

/** 加载失败的具体原因：区分「版本过高」与「文件损坏」，让 UI 能给出可操作提示。 */
export type DeckLoadFailure =
  | { kind: "missing" }
  | { kind: "futureVersion"; version?: number }
  | { kind: "corrupted"; error?: string };

export interface DeckLoadResult {
  deck: Deck | null;
  failure: DeckLoadFailure | null;
  warnings: string[];
}

/**
 * 带失败原因的加载。
 *
 * 为什么需要它：原先 `loadDeck` 把「文件不存在」「版本过高」「JSON 损坏」
 * 一律返回 null，Editor 于是统一显示「生成大纲后将在此预览」——用户从别的
 * 设备导入/降级应用后打开项目，看到的是「这个项目是空的」，而不是「版本过高，
 * 请升级应用」。数据其实还在，只是打不开，这种提示会误导用户以为数据丢了。
 */
export async function loadDeckDetailed(id: string): Promise<DeckLoadResult> {
  const dir = await getDataDir();
  const path = await joinPath(dir, "decks", `${id}.json`);
  const raw = await readText(path);
  if (!raw) return { deck: null, failure: { kind: "missing" }, warnings: [] };

  const result = parseStoredDeck(raw);
  if (!result.success || !result.data) {
    console.error("loadDeck failed:", result.error);
    if (result.futureVersion) {
      return {
        deck: null,
        failure: {
          kind: "futureVersion",
          version: result.futureVersionNumber,
        },
        warnings: result.warnings ?? [],
      };
    }
    return {
      deck: null,
      failure: { kind: "corrupted", error: result.error },
      warnings: result.warnings ?? [],
    };
  }
  return {
    deck: result.data as unknown as Deck,
    failure: null,
    warnings: result.warnings ?? [],
  };
}

export async function saveDeck(deck: Deck): Promise<void> {
  const dir = await getDataDir();
  const path = await joinPath(dir, "decks", `${deck.id}.json`);
  await writeText(path, JSON.stringify(deck, null, 2));
  await updateIndex(dir, {
    id: deck.id,
    title: deck.title,
    slidesCount: deck.slides.length,
    createdAt: deck.createdAt,
    updatedAt: deck.updatedAt,
  });
}

// ---- 索引管理（带简单排它锁） ----

let indexLock: Promise<void> = Promise.resolve();

function withIndexLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = indexLock;
  let release: () => void;
  indexLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  return prev.then(fn).finally(() => release!());
}

async function indexPath(dir: string): Promise<string> {
  return joinPath(dir, "decks", "index.json");
}

async function readIndex(dir: string): Promise<DeckMeta[] | null> {
  const path = await indexPath(dir);
  const raw = await readText(path);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed as DeckMeta[];
  } catch {
    return null;
  }
}

async function writeIndex(dir: string, index: DeckMeta[]): Promise<void> {
  const path = await indexPath(dir);
  await writeText(path, JSON.stringify(index, null, 2));
}

async function updateIndex(dir: string, meta: DeckMeta): Promise<void> {
  return withIndexLock(async () => {
    const index = (await readIndex(dir)) || (await rebuildIndex(dir));
    if (!index) return;
    const existing = index.findIndex((m) => m.id === meta.id);
    if (existing !== -1) {
      index[existing] = meta;
    } else {
      index.push(meta);
    }
    index.sort((a, b) => b.updatedAt - a.updatedAt);
    await writeIndex(dir, index);
  });
}

async function removeFromIndex(dir: string, id: string): Promise<void> {
  const index = (await readIndex(dir)) || (await rebuildIndex(dir));
  if (!index) return;
  const filtered = index.filter((m) => m.id !== id);
  await writeIndex(dir, filtered);
}

async function rebuildIndex(dir: string): Promise<DeckMeta[]> {
  const { decks } = await scanDeckFiles(dir);
  decks.sort((a, b) => b.updatedAt - a.updatedAt);
  await writeIndex(dir, decks);
  return decks;
}

/** 损坏 deck 的清单项：文件还在磁盘上，只是解析不出可用结构。 */
export interface CorruptedDeck {
  /** deck id（= 文件名去掉 .json），用户可据此在磁盘上定位文件 */
  id: string;
  /** 解析失败的原因，供日志与界面提示 */
  error: string;
}

/**
 * 损坏 deck 在列表里的占位 meta：标题回退到 id 前 8 位、0 页。
 * 目的不是让它「看起来正常」，而是**不让它凭空消失**——用户至少能看到
 * 「有这么个项目，但读不出来」，而不是以为数据丢了。
 */
function corruptedPlaceholder(id: string): DeckMeta {
  return {
    id,
    title: `项目 ${id.slice(0, 8)}`,
    slidesCount: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

/**
 * 单个 deck 文件的 meta 解析结果。
 *
 * 关键区分：`{ ok:false }` 只用于「文件读到了、但内容不是可用 deck」；
 * 「文件不存在」由调用方在读取阶段处理，不能混为一谈——否则损坏 deck
 * 会被当成不存在而被静默丢弃（旧实现正是如此）。
 */
type DeckMetaParse =
  { ok: true; meta: DeckMeta } | { ok: false; error: string };

/**
 * 解析 deck 文件内容 → 索引 meta。
 *
 * 只做「能读出结构吗」这一层判断，不跑 parseStoredDeck 的迁移/修复/schema 校验：
 * 1. 列表只是导航，schema 层校验由打开时的 loadDeckDetailed 负责（那里的失败
 *    会区分「版本过高」与「损坏」，能给出可操作提示）；
 * 2. 每次列表都全量跑迁移会让首页解析成本翻倍（大 deck 每页带 SVG）。
 * 因此这里的 corrupted 专指「JSON 都读不出来」——正是旧实现里让项目
 * 从首页永久消失的那一类。
 */
function parseDeckFileMeta(raw: string, fileId: string): DeckMetaParse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "JSON 解析失败",
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "内容不是 deck 对象" };
  }
  const obj = parsed as Record<string, unknown>;
  const slides = Array.isArray(obj.slides) ? obj.slides : [];
  return {
    ok: true,
    meta: {
      // 身份一律用文件名（saveDeck 以 `${deck.id}.json` 落盘）：文件内 id 与
      // 文件名不一致时，用文件名才能让「列表项 → loadDeck(id)」指向真实文件。
      id: fileId,
      title:
        typeof obj.title === "string" && obj.title.trim()
          ? obj.title
          : corruptedPlaceholder(fileId).title,
      slidesCount: slides.length,
      createdAt: typeof obj.createdAt === "number" ? obj.createdAt : 0,
      updatedAt: typeof obj.updatedAt === "number" ? obj.updatedAt : 0,
    },
  };
}

/** 列出一份 decks 目录下的全部 deck 文件 id（web 走 localStorage，桌面走 IPC） */
async function listDeckFileIds(dir: string): Promise<string[]> {
  const ids: string[] = [];
  const PREFIX = "ppt-agent-data/decks/";
  if (!isTauri) {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PREFIX) && key.endsWith(".json")) {
        const id = key.slice(PREFIX.length, -".json".length);
        // index.json 是索引本身，不是 deck
        if (id !== "index") ids.push(id);
      }
    }
    return ids;
  }
  try {
    const inv = await getInvoke();
    if (!inv) return ids;
    const decksDir = await joinPath(dir, "decks");
    for (const name of await inv<string[]>("list_directory", {
      path: decksDir,
    })) {
      if (name.endsWith(".json") && name !== "index.json") {
        ids.push(name.replace(/\.json$/, ""));
      }
    }
  } catch (e) {
    // 列目录失败属于环境问题（无权限/目录不可读），不是数据损坏；
    // 但要留痕，否则首页「空列表」会被误读成「数据没了」。
    console.warn("列出 decks 目录失败：", e);
  }
  return ids;
}

/** 读取单个 deck 文件原文；不存在（或读失败）返回 null */
async function readDeckFile(dir: string, id: string): Promise<string | null> {
  if (!isTauri) return localStorage.getItem(`ppt-agent-data/decks/${id}.json`);
  return readText(await joinPath(dir, "decks", `${id}.json`));
}

/**
 * 扫描 decks 目录：解析可用的进 decks，解析失败的进 corrupted。
 *
 * `knownIds` 提供时只处理索引外的文件（首页对账自愈的省成本路径）——
 * 已登记且能打开的文件无需每次重解析。
 */
async function scanDeckFiles(
  dir: string,
  knownIds?: Set<string>,
): Promise<{ decks: DeckMeta[]; corrupted: CorruptedDeck[] }> {
  const decks: DeckMeta[] = [];
  const corrupted: CorruptedDeck[] = [];
  for (const id of await listDeckFileIds(dir)) {
    if (knownIds?.has(id)) continue;
    const raw = await readDeckFile(dir, id);
    // 读取阶段拿不到内容 = 文件不存在/读失败，不是损坏，直接跳过
    if (raw == null) continue;
    const parsedMeta = parseDeckFileMeta(raw, id);
    if (!parsedMeta.ok) {
      corrupted.push({ id, error: parsedMeta.error });
      continue;
    }
    // 能解析但不能打开（未来版本 deck）：仍按正常项目列出，打开时由
    // loadDeckDetailed 给出「请升级应用」的可操作提示。
    decks.push(parsedMeta.meta);
  }
  return { decks, corrupted };
}

export async function listDecks(): Promise<DeckMeta[]> {
  return (await listDecksDetailed()).decks;
}

export interface DeckListResult {
  /** 首页列表：含损坏 deck 的占位项（不写入索引，只在读取时合并） */
  decks: DeckMeta[];
  /** 读不出来的 deck：界面据此提示「N 个项目无法读取」 */
  corrupted: CorruptedDeck[];
}

/**
 * 带损坏清单的列表。
 *
 * 为什么需要它：旧实现对解析失败的 deck 一律 `catch { /* skip *\/ }`，
 * 一个损坏文件就此从首页**永久消失**且毫无提示，用户会以为数据丢了、
 * 反复重启也无效（每次都被跳过）。这里改为「标记 + 上报」：
 * - 损坏项以占位 meta 出现在列表里，不会消失；
 * - 同时汇总进 corrupted，供界面提示用户去磁盘上取回原文件；
 * - **绝不删除**损坏文件（静默删除是更糟的数据丢失）。
 * 占位项不写回 index.json：文件被修复后下次列表即恢复真实信息。
 */
export async function listDecksDetailed(): Promise<DeckListResult> {
  const dir = await getDataDir();
  const cached = await readIndex(dir);
  const knownIds = new Set((cached ?? []).map((m) => m.id));
  const scanned = await scanDeckFiles(dir, cached ? knownIds : undefined);

  // 索引缺失：以扫描结果重建（只写可解析项，损坏项不落索引）
  if (!cached) {
    const sorted = [...scanned.decks].sort((a, b) => b.updatedAt - a.updatedAt);
    await writeIndex(dir, sorted);
    return {
      decks: mergeCorrupted(sorted, scanned.corrupted),
      corrupted: scanned.corrupted,
    };
  }

  const fresh = scanned.decks.filter((m) => !knownIds.has(m.id));
  if (fresh.length > 0) {
    const merged = [...cached, ...fresh].sort(
      (a, b) => b.updatedAt - a.updatedAt,
    );
    await writeIndex(dir, merged);
    return {
      decks: mergeCorrupted(merged, scanned.corrupted),
      corrupted: scanned.corrupted,
    };
  }
  return {
    decks: mergeCorrupted(cached, scanned.corrupted),
    corrupted: scanned.corrupted,
  };
}

/** 把损坏 deck 的占位项并入列表（去重，且排在末尾：0 更新时间自然垫底） */
function mergeCorrupted(
  decks: DeckMeta[],
  corrupted: CorruptedDeck[],
): DeckMeta[] {
  if (corrupted.length === 0) return decks;
  const present = new Set(decks.map((m) => m.id));
  const placeholders = corrupted
    .filter((c) => !present.has(c.id))
    .map((c) => corruptedPlaceholder(c.id));
  return [...decks, ...placeholders];
}

/** 只读损坏清单：供界面在首页给一条「N 个项目无法读取」提示 */
export async function listCorruptedDecks(): Promise<CorruptedDeck[]> {
  return (await listDecksDetailed()).corrupted;
}

export async function deleteDeck(id: string): Promise<void> {
  const dir = await getDataDir();
  if (!isTauri) {
    localStorage.removeItem(`ppt-agent-data/decks/${id}.json`);
    await removeFromIndex(dir, id);
    return;
  }
  try {
    const inv = await getInvoke();
    if (!inv) return;
    const path = await joinPath(dir, "decks", `${id}.json`);
    await inv("delete_file", { path });
    await removeFromIndex(dir, id);
  } catch (e) {
    console.error("deleteDeck failed:", e);
  }
}

// ---- 自定义配色 ----

const CUSTOM_PALETTE_PREFIX = "custom-";

export async function saveCustomPalette(p: Palette): Promise<void> {
  const dir = await getDataDir();
  const path = await joinPath(dir, "palettes", `${p.id}.json`);
  await writeText(path, JSON.stringify(p, null, 2));
}

export async function listCustomPalettes(): Promise<Palette[]> {
  const dir = await getDataDir();
  const out: Palette[] = [];

  if (!isTauri) {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key &&
        key.startsWith("ppt-agent-data/palettes/") &&
        key.endsWith(".json")
      ) {
        const raw = localStorage.getItem(key);
        if (raw) {
          try {
            const p = JSON.parse(raw) as Palette;
            if (p.id?.startsWith(CUSTOM_PALETTE_PREFIX)) out.push(p);
          } catch {
            /* skip */
          }
        }
      }
    }
  } else {
    try {
      const inv = await getInvoke();
      if (inv) {
        const palettesDir = await joinPath(dir, "palettes");
        const names = await inv<string[]>("list_directory", {
          path: palettesDir,
        });
        for (const name of names) {
          if (name.endsWith(".json")) {
            const raw = await readText(await joinPath(palettesDir, name));
            if (raw) {
              try {
                const p = JSON.parse(raw) as Palette;
                if (p.id?.startsWith(CUSTOM_PALETTE_PREFIX)) out.push(p);
              } catch {
                /* skip */
              }
            }
          }
        }
      }
    } catch {
      /* skip */
    }
  }

  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

export async function deleteCustomPalette(id: string): Promise<void> {
  const dir = await getDataDir();
  if (!isTauri) {
    localStorage.removeItem(`ppt-agent-data/palettes/${id}.json`);
    return;
  }
  try {
    const inv = await getInvoke();
    if (!inv) return;
    const path = await joinPath(dir, "palettes", `${id}.json`);
    await inv("delete_file", { path });
  } catch (e) {
    console.error("deleteCustomPalette failed:", e);
  }
}

// ---- 工厂函数 ----

/** 各语言下的「未命名」默认标题：自动命名逻辑据此判断项目是否仍是默认名 */
const UNTITLED_DECK_TITLES = new Set(["未命名项目", "Untitled"]);

/** deck 标题是否仍为任一语言下的默认名（用于 AI 生成后自动命名等场景） */
export function isUntitledDeck(deck: { title: string }): boolean {
  return UNTITLED_DECK_TITLES.has(deck.title.trim());
}

export function createEmptyDeck(title = "未命名项目"): Deck {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    version: CURRENT_DECK_VERSION,
    title,
    design: DEFAULT_DESIGN,
    slides: [],
    createdAt: now,
    updatedAt: now,
  };
}
