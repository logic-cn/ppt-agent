import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// 注意：saveSettings 的真实签名是 Promise<SaveSettingsReport>（返回
// { keychainError }），mock 必须忠实返回该形状——否则 store 里
// `report.keychainError` 的解构分支永不执行，密钥写失败告警链就是假测。
vi.mock("@/services/storage", () => ({
  loadSettings: vi.fn().mockResolvedValue(null),
  saveSettings: vi.fn().mockResolvedValue({ keychainError: null }),
}));

import { useSettingsStore } from "@/store/settings";
import { loadSettings, saveSettings } from "@/services/storage";
import { PROVIDER_PRESETS } from "@/types/llm";
import type { AppSettings } from "@/types/llm";

function baseSettings(): AppSettings {
  return {
    version: 1,
    activeProvider: "deepseek",
    providers: {} as AppSettings["providers"],
    pexelsApiKey: "",
    researchEnabled: false,
    tavilyApiKey: "",
    lang: "zh",
    theme: "system",
  };
}

/** 推进 debouncedSave 的 300ms 窗口并等 flushSave 的异步链跑完 */
async function flushDebouncedSave(): Promise<void> {
  await vi.advanceTimersByTimeAsync(300);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadSettings).mockResolvedValue(null);
  vi.mocked(saveSettings).mockResolvedValue({ keychainError: null });
  // 落盘去抖用真实 setTimeout 会跨用例串扰，统一用假定时器
  vi.useFakeTimers();
  useSettingsStore.setState({
    settings: baseSettings(),
    loaded: true,
    secretWarning: null,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useSettingsStore 语言/主题", () => {
  it("setLang 更新语言并保留其余设置", () => {
    useSettingsStore.getState().setLang("en");
    const s = useSettingsStore.getState().settings;
    expect(s.lang).toBe("en");
    expect(s.activeProvider).toBe("deepseek");
  });

  it("setTheme 更新主题", () => {
    useSettingsStore.getState().setTheme("dark");
    expect(useSettingsStore.getState().settings.theme).toBe("dark");
  });
});

describe("useSettingsStore 自定义模型", () => {
  it("addCustomProvider 新增 custom-* 提供商", () => {
    const id = useSettingsStore.getState().addCustomProvider();
    expect(id).toMatch(/^custom-/);
    const cfg = useSettingsStore.getState().settings.providers[id];
    expect(cfg).toBeDefined();
    expect(cfg.baseUrl).toBe("");
    expect(cfg.model).toBe("");
  });

  it("removeCustomProvider 删除并回退到默认本地模型", () => {
    const store = useSettingsStore.getState();
    const id = store.addCustomProvider();
    useSettingsStore.setState((s) => ({
      settings: { ...s.settings, activeProvider: id },
    }));
    useSettingsStore.getState().removeCustomProvider(id);
    const s = useSettingsStore.getState().settings;
    expect(s.providers[id]).toBeUndefined();
    // 回退到默认本地模型，避免切到通常没有 API Key 的远程服务
    expect(s.activeProvider).toBe("local");
  });

  it("removeCustomProvider 删除非激活 provider 时不改动 activeProvider", () => {
    const id = useSettingsStore.getState().addCustomProvider();
    useSettingsStore.getState().removeCustomProvider(id);
    expect(useSettingsStore.getState().settings.activeProvider).toBe(
      "deepseek",
    );
  });
});

describe("useSettingsStore 普通字段写回", () => {
  it("setActiveProvider / setPexelsApiKey 写入并触发一次落盘", async () => {
    useSettingsStore.getState().setActiveProvider("local");
    useSettingsStore.getState().setPexelsApiKey("px-key");
    expect(useSettingsStore.getState().settings.activeProvider).toBe("local");
    expect(useSettingsStore.getState().settings.pexelsApiKey).toBe("px-key");

    await flushDebouncedSave();
    // 两次变更被 300ms 去抖合并成一次落盘
    expect(saveSettings).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(saveSettings).mock.calls[0][0];
    expect(saved.activeProvider).toBe("local");
    expect(saved.pexelsApiKey).toBe("px-key");
  });

  it("setResearch 支持只改 enabled 或只改 apiKey", async () => {
    useSettingsStore.getState().setResearch({ enabled: true });
    expect(useSettingsStore.getState().settings.researchEnabled).toBe(true);
    expect(useSettingsStore.getState().settings.tavilyApiKey).toBe("");

    useSettingsStore.getState().setResearch({ apiKey: "tv-key" });
    expect(useSettingsStore.getState().settings.researchEnabled).toBe(true);
    expect(useSettingsStore.getState().settings.tavilyApiKey).toBe("tv-key");
    await flushDebouncedSave();
  });

  it("updateProvider 合并 patch 且保留未提及字段", () => {
    const preset = PROVIDER_PRESETS.deepseek;
    useSettingsStore.setState((s) => ({
      settings: {
        ...s.settings,
        providers: {
          ...s.settings.providers,
          deepseek: { ...preset, apiKey: "old", enabled: true },
        },
      },
    }));

    useSettingsStore.getState().updateProvider("deepseek", { apiKey: "new" });
    const cfg = useSettingsStore.getState().settings.providers.deepseek;
    expect(cfg.apiKey).toBe("new");
    expect(cfg.enabled).toBe(true);
    expect(cfg.baseUrl).toBe(preset.baseUrl);
  });

  it("getProviderApiKey 返回当前 provider 的 apiKey，未知 provider 返回 null", async () => {
    const { getProviderApiKey } = await import("@/store/settings");
    useSettingsStore.setState((s) => ({
      settings: {
        ...s.settings,
        providers: {
          ...s.settings.providers,
          deepseek: {
            ...PROVIDER_PRESETS.deepseek,
            apiKey: "sk-abc",
            enabled: true,
          },
        },
      },
    }));
    expect(getProviderApiKey("deepseek")).toBe("sk-abc");
    expect(getProviderApiKey("custom-nope")).toBeNull();
  });
});

describe("密钥存储写失败 → secretWarning 告警链（T-3 回归）", () => {
  // 这条链路是 P0-3 的「用户可见」半边：
  //   storage.saveSettings 捕获 keychain 写失败 → 返回 { keychainError }
  //   → settings.flushSave 读到后 setState({ secretWarning })
  //   → SettingsDialog 展示。
  // 只要任一环被改坏，下面三个用例必须变红。

  it("keychainError 非空时把原因写入 secretWarning（用户能看到）", async () => {
    vi.mocked(saveSettings).mockResolvedValue({
      keychainError: "keychain boom",
    });

    expect(useSettingsStore.getState().secretWarning).toBeNull();
    useSettingsStore.getState().setLang("en");
    await flushDebouncedSave();

    expect(useSettingsStore.getState().secretWarning).toBe("keychain boom");
  });

  it("keychainError 为 null 时不误报告警", async () => {
    vi.mocked(saveSettings).mockResolvedValue({ keychainError: null });

    useSettingsStore.getState().setLang("en");
    await flushDebouncedSave();

    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(useSettingsStore.getState().secretWarning).toBeNull();
  });

  it("saveSettings 整体 reject 时吞掉异常、不产生告警（避免未处理 rejection）", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    vi.mocked(saveSettings).mockRejectedValue(new Error("disk full"));

    useSettingsStore.getState().setLang("en");
    await flushDebouncedSave();

    expect(useSettingsStore.getState().secretWarning).toBeNull();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("clearSecretWarning 清空告警（设置页关闭提示）", async () => {
    vi.mocked(saveSettings).mockResolvedValue({ keychainError: "boom" });
    useSettingsStore.getState().setLang("en");
    await flushDebouncedSave();
    expect(useSettingsStore.getState().secretWarning).toBe("boom");

    useSettingsStore.getState().clearSecretWarning();
    expect(useSettingsStore.getState().secretWarning).toBeNull();
  });

  it("连续两次失败以最后一次的 keychainError 为准", async () => {
    vi.mocked(saveSettings).mockResolvedValue({ keychainError: "first" });
    useSettingsStore.getState().setLang("en");
    await flushDebouncedSave();

    vi.mocked(saveSettings).mockResolvedValue({ keychainError: "second" });
    useSettingsStore.getState().setTheme("dark");
    await flushDebouncedSave();

    expect(useSettingsStore.getState().secretWarning).toBe("second");
  });

  it("beforeunload 时立即落盘，不等 300ms 去抖窗口", () => {
    useSettingsStore.getState().setLang("en");
    expect(saveSettings).not.toHaveBeenCalled();

    window.dispatchEvent(new Event("beforeunload"));

    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(vi.mocked(saveSettings).mock.calls[0][0].lang).toBe("en");
  });
});

describe("useSettingsStore.load 兼容旧配置", () => {
  it("activeProvider 指向已下线的 provider 时回退到 local", async () => {
    vi.mocked(loadSettings).mockResolvedValue({
      ...baseSettings(),
      activeProvider: "qwen" as AppSettings["activeProvider"],
      providers: {
        deepseek: { ...PROVIDER_PRESETS.deepseek, apiKey: "", enabled: true },
      } as AppSettings["providers"],
    });

    await useSettingsStore.getState().load();

    expect(useSettingsStore.getState().settings.activeProvider).toBe("local");
    expect(useSettingsStore.getState().loaded).toBe(true);
  });

  it("缺失的内置 provider 预设会被补齐，已有项不被覆盖", async () => {
    vi.mocked(loadSettings).mockResolvedValue({
      ...baseSettings(),
      providers: {
        deepseek: {
          ...PROVIDER_PRESETS.deepseek,
          apiKey: "sk-keep",
          enabled: true,
        },
      } as AppSettings["providers"],
    });

    await useSettingsStore.getState().load();

    const providers = useSettingsStore.getState().settings.providers;
    // 用户已配置的那一项保持原样
    expect(providers.deepseek.apiKey).toBe("sk-keep");
    // 缺失的内置项被补上，且 apiKey 为空（不得凭空造出凭据）
    expect(providers.local).toBeDefined();
    expect(providers.local.apiKey).toBe("");
    expect(providers.local.enabled).toBe(false);
  });

  it("loadSettings 返回 null 时保留当前设置", async () => {
    useSettingsStore.setState({
      settings: { ...baseSettings(), lang: "en" },
    });
    vi.mocked(loadSettings).mockResolvedValue(null);

    await useSettingsStore.getState().load();

    expect(useSettingsStore.getState().settings.lang).toBe("en");
    expect(useSettingsStore.getState().loaded).toBe(true);
  });
});
