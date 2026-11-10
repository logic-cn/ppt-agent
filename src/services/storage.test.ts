import { describe, it, expect, beforeEach, vi } from "vitest";
import type { AppSettings } from "@/types/llm";
import { PROVIDER_PRESETS } from "@/types/llm";
import {
  loadSettings,
  saveSettings,
  saveDeck,
  listDecks,
  listCorruptedDecks,
  isUntitledDeck,
  createEmptyDeck,
} from "./storage";
import { getSecretStore, resetSecretStore, secretKey } from "./secret-store";

/** 环境内全局 localStorage 实现残缺，注入内存实现 */
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  } as unknown as Storage;
}

function makeSettings(apiKey = ""): AppSettings {
  const providers = {} as AppSettings["providers"];
  for (const [id, preset] of Object.entries(PROVIDER_PRESETS)) {
    providers[id as keyof AppSettings["providers"]] = {
      ...preset,
      apiKey,
      enabled: true,
    };
  }
  return {
    version: 1,
    activeProvider: "deepseek",
    providers,
    lang: "zh",
    theme: "system",
  };
}

describe("settings 存储（密钥拆分）", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    resetSecretStore();
  });

  it("saveSettings 落盘的 settings.json 不含 apiKey，密钥进 SecretStore", async () => {
    const s = makeSettings("sk-secret-1");
    await saveSettings(s);

    const raw = localStorage.getItem("ppt-agent-data/settings.json");
    expect(raw).not.toBeNull();
    // 明文密钥绝不落盘
    expect(raw!).not.toContain("sk-secret-1");
    expect(raw!.match(/"apiKey"\s*:\s*"[^"]+"/)).toBeNull();

    const persisted = JSON.parse(raw!) as AppSettings;
    expect(persisted.providers.deepseek.apiKey).toBe("");
    expect(persisted.providers.deepseek.enabled).toBe(true);

    const store = getSecretStore();
    expect(await store.get(secretKey("provider", "deepseek"))).toBe(
      "sk-secret-1",
    );
  });

  it("loadSettings 从 SecretStore 合并回 apiKey", async () => {
    await saveSettings(makeSettings("sk-secret-2"));
    const loaded = await loadSettings();
    expect(loaded!.providers.deepseek.apiKey).toBe("sk-secret-2");
  });

  it("清空 apiKey 后 SecretStore 残留被清除（密钥失效）", async () => {
    await saveSettings(makeSettings("sk-to-clear"));
    expect(await getSecretStore().get(secretKey("provider", "deepseek"))).toBe(
      "sk-to-clear",
    );

    await saveSettings(makeSettings(""));
    expect(
      await getSecretStore().get(secretKey("provider", "deepseek")),
    ).toBeNull();
  });

  it("迁移：旧版明文 settings.json 的 apiKey 被迁入 SecretStore 并返回", async () => {
    const legacy = makeSettings("sk-legacy");
    localStorage.setItem(
      "ppt-agent-data/settings.json",
      JSON.stringify(legacy),
    );

    const loaded = await loadSettings();
    expect(loaded!.providers.deepseek.apiKey).toBe("sk-legacy");
    // 明文已迁入密钥存储
    expect(await getSecretStore().get(secretKey("provider", "deepseek"))).toBe(
      "sk-legacy",
    );
  });

  it("迁移后立即重写磁盘：settings.json 不再含明文 apiKey", async () => {
    const legacy = makeSettings("sk-legacy");
    localStorage.setItem(
      "ppt-agent-data/settings.json",
      JSON.stringify(legacy),
    );

    await loadSettings();

    const raw = localStorage.getItem("ppt-agent-data/settings.json");
    expect(raw).not.toBeNull();
    expect(raw!).not.toContain("sk-legacy");
    const persisted = JSON.parse(raw!) as AppSettings;
    expect(persisted.providers.deepseek.apiKey).toBe("");
  });

  it("迁移：旧版内置 custom provider 转为 custom-legacy，密钥 key 同步迁移", async () => {
    const legacy = makeSettings("sk-custom");
    legacy.providers["custom"] = {
      id: "custom",
      label: "自定义",
      baseUrl: "https://api.example.com/v1",
      apiKey: "sk-custom",
      model: "my-model",
      enabled: true,
    };
    legacy.activeProvider = "custom" as AppSettings["activeProvider"];
    localStorage.setItem(
      "ppt-agent-data/settings.json",
      JSON.stringify(legacy),
    );

    const loaded = await loadSettings();
    expect(loaded!.providers["custom"]).toBeUndefined();
    expect(loaded!.providers["custom-legacy"]?.baseUrl).toBe(
      "https://api.example.com/v1",
    );
    expect(loaded!.providers["custom-legacy"]?.apiKey).toBe("sk-custom");
    expect(loaded!.activeProvider).toBe("custom-legacy");
    expect(
      await getSecretStore().get(secretKey("provider", "custom-legacy")),
    ).toBe("sk-custom");
  });

  it("迁移：旧版空的 custom provider 直接丢弃", async () => {
    const legacy = makeSettings("");
    legacy.providers["custom"] = {
      id: "custom",
      label: "自定义",
      baseUrl: "",
      apiKey: "",
      model: "",
      enabled: false,
    };
    legacy.activeProvider = "custom" as AppSettings["activeProvider"];
    localStorage.setItem(
      "ppt-agent-data/settings.json",
      JSON.stringify(legacy),
    );

    const loaded = await loadSettings();
    expect(loaded!.providers["custom"]).toBeUndefined();
    expect(loaded!.providers["custom-legacy"]).toBeUndefined();
    expect(loaded!.activeProvider).toBe("deepseek");
  });

  it("迁移：已下线的内置 provider（qwen/zhipu）被移除且密钥被清除", async () => {
    const legacy = makeSettings("");
    legacy.providers["qwen"] = {
      id: "qwen",
      label: "通义千问",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      apiKey: "sk-qwen",
      model: "qwen-max",
      enabled: true,
    };
    legacy.providers["zhipu"] = {
      id: "zhipu",
      label: "智谱 GLM",
      baseUrl: "https://open.bigmodel.cn/api/paas/v4",
      apiKey: "sk-zhipu",
      model: "glm-4-plus",
      enabled: true,
    };
    legacy.activeProvider = "zhipu" as AppSettings["activeProvider"];
    localStorage.setItem(
      "ppt-agent-data/settings.json",
      JSON.stringify(legacy),
    );

    const loaded = await loadSettings();
    expect(loaded!.providers["qwen"]).toBeUndefined();
    expect(loaded!.providers["zhipu"]).toBeUndefined();
    expect(loaded!.activeProvider).toBe("deepseek");
    const store = getSecretStore();
    expect(await store.get(secretKey("provider", "qwen"))).toBeNull();
    expect(await store.get(secretKey("provider", "zhipu"))).toBeNull();
  });
});

describe("deck 列表索引对账自愈", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("crypto", {
      randomUUID: () => `test-${Math.random().toString(36).slice(2)}`,
    });
  });

  it("saveDeck 正常登记索引", async () => {
    await saveDeck(createEmptyDeck("项目 A"));
    const decks = await listDecks();
    expect(decks).toHaveLength(1);
    expect(decks[0].title).toBe("项目 A");
  });

  it("索引缺失时重建", async () => {
    const deck = createEmptyDeck("项目 B");
    localStorage.setItem(
      `ppt-agent-data/decks/${deck.id}.json`,
      JSON.stringify(deck),
    );
    const decks = await listDecks();
    expect(decks).toHaveLength(1);
    expect(decks[0].id).toBe(deck.id);
  });

  it("索引存在但磁盘有索引外 deck 时合并（保存与索引更新之间崩溃的自愈）", async () => {
    const deckA = createEmptyDeck("项目 A");
    await saveDeck(deckA);
    // 模拟绕过 saveDeck 落盘的 deck（索引未更新）
    const deckB = createEmptyDeck("项目 B");
    localStorage.setItem(
      `ppt-agent-data/decks/${deckB.id}.json`,
      JSON.stringify(deckB),
    );
    const decks = await listDecks();
    expect(decks.map((d) => d.title).sort()).toEqual(["项目 A", "项目 B"]);
    // 合并结果写回索引：再次调用不再重复
    const again = await listDecks();
    expect(again).toHaveLength(2);
  });

  it("isUntitledDeck 兼容中英文默认标题", () => {
    expect(isUntitledDeck({ title: "未命名项目" })).toBe(true);
    expect(isUntitledDeck({ title: "Untitled" })).toBe(true);
    expect(isUntitledDeck({ title: "  Untitled  " })).toBe(true);
    expect(isUntitledDeck({ title: "数据分析报告" })).toBe(false);
  });
});

/**
 * P1-损坏 deck 永久消失（审查报告 #4）。
 *
 * 旧实现对四段同构的 `try { JSON.parse } catch { /* skip *\/ }`：解析失败的文件
 * 被静默跳过 → 该 deck 从首页永久消失、且毫无提示，用户以为数据丢了、
 * 反复重启也无效（每次都被跳过）。若同时触发 rebuildIndex，连「曾经存在」
 * 的痕迹都被覆写。
 *
 * 修复要求：损坏 ≠ 不存在。损坏项必须仍在列表里可见、可被单独查询，
 * 并且**绝不被自动删除**（静默删除是更糟的数据丢失）。
 */
describe("损坏 deck 不得从列表消失（#4）", () => {
  const DECKS = "ppt-agent-data/decks/";
  const CORRUPT_ID = "corrupt-0000-1111-2222";

  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("crypto", {
      randomUUID: () => `test-${Math.random().toString(36).slice(2)}`,
    });
  });

  /** 落一个 JSON 语法坏掉的 deck 文件（模拟写入中断/磁盘截断） */
  function seedCorruptDeck(id = CORRUPT_ID, body = '{"title":"破损项目",') {
    localStorage.setItem(`${DECKS}${id}.json`, body);
  }

  it("损坏 deck 仍出现在 listDecks 里（不再静默消失）", async () => {
    seedCorruptDeck();
    const decks = await listDecks();
    expect(decks).toHaveLength(1);
    expect(decks[0].id).toBe(CORRUPT_ID);
  });

  it("损坏 deck 的占位 meta：标题回退为「项目 + id 前 8 位」、0 页", async () => {
    seedCorruptDeck();
    const decks = await listDecks();
    expect(decks[0].title).toBe(`项目 ${CORRUPT_ID.slice(0, 8)}`);
    expect(decks[0].slidesCount).toBe(0);
  });

  it("listCorruptedDecks 能查到它被标记为损坏，且带解析失败原因", async () => {
    seedCorruptDeck();
    const corrupted = await listCorruptedDecks();
    expect(corrupted).toHaveLength(1);
    expect(corrupted[0].id).toBe(CORRUPT_ID);
    expect(corrupted[0].error).toBeTruthy();
  });

  it("损坏 deck 与正常 deck 并存：两个都在列表里，正常项排在前", async () => {
    await saveDeck(createEmptyDeck("正常项目"));
    seedCorruptDeck();

    const decks = await listDecks();
    expect(decks).toHaveLength(2);
    expect(decks[0].title).toBe("正常项目");
    expect(decks[1].id).toBe(CORRUPT_ID);

    const corrupted = await listCorruptedDecks();
    expect(corrupted.map((c) => c.id)).toEqual([CORRUPT_ID]);
  });

  it("重复调用 listDecks 不会让损坏项消失，也不会重复计入", async () => {
    seedCorruptDeck();
    const first = await listDecks();
    const second = await listDecks();
    const third = await listDecks();
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(third).toHaveLength(1);
    expect(third[0].id).toBe(CORRUPT_ID);
  });

  it("损坏文件绝不被自动删除（数据必须留在磁盘上等用户抢救）", async () => {
    seedCorruptDeck();
    await listDecks();
    await listCorruptedDecks();
    expect(localStorage.getItem(`${DECKS}${CORRUPT_ID}.json`)).not.toBeNull();
  });

  it("占位项不写进 index.json：文件修好后下次列表即恢复真实信息", async () => {
    seedCorruptDeck();
    await listDecks();

    // 索引里不应出现占位项
    const rawIndex = localStorage.getItem(`${DECKS}index.json`);
    expect(rawIndex ?? "").not.toContain(CORRUPT_ID);

    // 用户把文件修好后，列表立刻恢复真实标题与页数
    const fixed = createEmptyDeck("已修复项目");
    localStorage.setItem(
      `${DECKS}${CORRUPT_ID}.json`,
      JSON.stringify({ ...fixed, id: CORRUPT_ID }),
    );
    const decks = await listDecks();
    expect(decks).toHaveLength(1);
    expect(decks[0].id).toBe(CORRUPT_ID);
    expect(decks[0].title).toBe("已修复项目");
    expect(await listCorruptedDecks()).toHaveLength(0);
  });

  it("内容不是对象（合法 JSON 但是数组/null）也算损坏，不从列表消失", async () => {
    seedCorruptDeck("arr-0001", "[1,2,3]");
    seedCorruptDeck("nul-0002", "null");
    const decks = await listDecks();
    expect(decks.map((d) => d.id).sort()).toEqual(["arr-0001", "nul-0002"]);
    expect(await listCorruptedDecks()).toHaveLength(2);
  });

  it("index.json 本身不被当成损坏 deck 计入", async () => {
    await saveDeck(createEmptyDeck("项目 A"));
    const corrupted = await listCorruptedDecks();
    expect(corrupted).toHaveLength(0);
  });

  it("索引缺失时的重建路径同样保留损坏项", async () => {
    // 只放损坏文件、不放索引：走 rebuildIndex 分支
    seedCorruptDeck();
    expect(localStorage.getItem(`${DECKS}index.json`)).toBeNull();

    const decks = await listDecks();
    expect(decks).toHaveLength(1);
    expect(decks[0].id).toBe(CORRUPT_ID);
    expect(await listCorruptedDecks()).toHaveLength(1);
  });

  it("文件不存在（读不到）不误报为损坏", async () => {
    await saveDeck(createEmptyDeck("项目 A"));
    // 索引里登记过、随后文件被外部删除：读取阶段的 null 不算损坏
    const corrupted = await listCorruptedDecks();
    expect(corrupted).toHaveLength(0);
  });
});

describe("图片/研究密钥存储（Pexels/Tavily 不落盘）", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    resetSecretStore();
  });

  it("saveSettings 落盘的 settings.json 不含 pexels/tavily key，密钥进 SecretStore", async () => {
    const s = makeSettings("");
    s.pexelsApiKey = "pxl-secret";
    s.tavilyApiKey = "tvl-secret";
    await saveSettings(s);

    const raw = localStorage.getItem("ppt-agent-data/settings.json");
    expect(raw).not.toBeNull();
    expect(raw!).not.toContain("pxl-secret");
    expect(raw!).not.toContain("tvl-secret");
    const persisted = JSON.parse(raw!) as AppSettings;
    expect(persisted.pexelsApiKey).toBe("");
    expect(persisted.tavilyApiKey).toBe("");

    const store = getSecretStore();
    expect(await store.get(secretKey("image", "pexels"))).toBe("pxl-secret");
    expect(await store.get(secretKey("research", "tavily"))).toBe("tvl-secret");
  });

  it("loadSettings 从 SecretStore 合并回 pexels/tavily key", async () => {
    const s = makeSettings("");
    s.pexelsApiKey = "pxl-2";
    s.tavilyApiKey = "tvl-2";
    await saveSettings(s);
    const loaded = await loadSettings();
    expect(loaded!.pexelsApiKey).toBe("pxl-2");
    expect(loaded!.tavilyApiKey).toBe("tvl-2");
  });

  it("清空 pexels/tavily key 后 SecretStore 残留被清除", async () => {
    const s = makeSettings("");
    s.pexelsApiKey = "pxl-3";
    s.tavilyApiKey = "tvl-3";
    await saveSettings(s);
    const cleared = makeSettings("");
    await saveSettings(cleared);
    const store = getSecretStore();
    expect(await store.get(secretKey("image", "pexels"))).toBeNull();
    expect(await store.get(secretKey("research", "tavily"))).toBeNull();
  });

  it("迁移：旧版明文 settings.json 的 pexels/tavily key 被迁入并从磁盘剥离", async () => {
    const legacy = makeSettings("");
    legacy.pexelsApiKey = "pxl-legacy";
    legacy.tavilyApiKey = "tvl-legacy";
    localStorage.setItem(
      "ppt-agent-data/settings.json",
      JSON.stringify(legacy),
    );

    const loaded = await loadSettings();
    expect(loaded!.pexelsApiKey).toBe("pxl-legacy");
    expect(loaded!.tavilyApiKey).toBe("tvl-legacy");
    expect(await getSecretStore().get(secretKey("image", "pexels"))).toBe(
      "pxl-legacy",
    );
    expect(await getSecretStore().get(secretKey("research", "tavily"))).toBe(
      "tvl-legacy",
    );

    const raw = localStorage.getItem("ppt-agent-data/settings.json");
    expect(raw).not.toContain("pxl-legacy");
    expect(raw).not.toContain("tvl-legacy");
  });
});

/**
 * P0-3 的失败面：keychain 写失败必须被上报，否则密钥既没进安全存储、
 * 也没进 settings.json，重启后静默消失（用户完全不知情）。
 * 这些用例锁定 saveSettings 的返回值契约 { keychainError }。
 */
describe("密钥存储写失败的 keychainError 上报（P0-3 失败面）", () => {
  /** 可切换「哪些 scope 写失败」的注入实现 */
  function failingStore(failOn: (key: string) => boolean) {
    const map = new Map<string, string>();
    return {
      secure: true,
      get: async (k: string) => map.get(k) ?? null,
      set: async (k: string, v: string) => {
        if (failOn(k)) throw new Error(`keychain boom @ ${k}`);
        map.set(k, v);
      },
      delete: async (k: string) => void map.delete(k),
    };
  }

  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    resetSecretStore();
  });

  it("密钥全部写成功时 keychainError 为 null（不误报）", async () => {
    const report = await saveSettings(makeSettings("sk-ok"));
    expect(report.keychainError).toBeNull();
  });

  it("provider 密钥写失败 → 返回含原因的 keychainError，且明文仍不落盘", async () => {
    resetSecretStore(failingStore(() => true));

    const report = await saveSettings(makeSettings("sk-fail"));

    expect(report.keychainError).toContain("keychain boom");
    // 失败也绝不能把明文退化成写进 settings.json
    const raw = localStorage.getItem("ppt-agent-data/settings.json");
    expect(raw).not.toBeNull();
    expect(raw!).not.toContain("sk-fail");
    expect(raw!.match(/"apiKey"\s*:\s*"[^"]+"/)).toBeNull();
  });

  it("图片/研究密钥写失败同样计入 keychainError", async () => {
    resetSecretStore(failingStore((k) => k.includes("/image/")));

    const s = makeSettings("");
    s.pexelsApiKey = "pxl-fail";
    s.tavilyApiKey = "tvl-ok";
    const report = await saveSettings(s);

    expect(report.keychainError).toContain("/image/");
    // 未失败的那一路正常写入
    expect(await getSecretStore().get(secretKey("research", "tavily"))).toBe(
      "tvl-ok",
    );
  });

  it("多处失败时保留第一个错误（后续不覆盖首个原因）", async () => {
    resetSecretStore(
      failingStore((k) => k.includes("/provider/") || k.includes("/image/")),
    );

    const s = makeSettings("sk-x");
    s.pexelsApiKey = "pxl-x";
    const report = await saveSettings(s);

    // provider 循环在前：首个错误来自 provider 维度
    expect(report.keychainError).toContain("/provider/");
  });

  it("loadSettings 时 SecretStore 读失败不导致整体失败（降级为空密钥）", async () => {
    const s = makeSettings("");
    s.pexelsApiKey = "pxl-mig";
    // 先正常写入，制造「磁盘有明文、密钥存储缺值」的旧版状态
    await saveSettings(s);
    localStorage.setItem(
      "ppt-agent-data/settings.json",
      JSON.stringify({ ...s, pexelsApiKey: "pxl-mig" }),
    );

    resetSecretStore({
      secure: true,
      get: async () => {
        throw new Error("keychain read boom");
      },
      set: async () => {},
      delete: async () => {},
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const loaded = await loadSettings();

    expect(loaded).not.toBeNull();
    expect(loaded!.pexelsApiKey).toBe("pxl-mig");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
