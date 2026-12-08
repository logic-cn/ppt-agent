import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  FirstRunExpectation,
  formatModelSize,
} from "@/components/first-run-expectation";
import { useModelStore } from "@/store/model";
import { useSettingsStore } from "@/store/settings";
import { MODEL_REGISTRY } from "@/services/model-manager";
import { PROVIDER_PRESETS } from "@/types/llm";

// jsdom 没有 window.__TAURI_INTERNALS__，不 mock 的话组件会走「非桌面端」兜底分支，
// 根本测不到本地模型的两条文案
vi.mock("@/services/model-manager", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/model-manager")
  >("@/services/model-manager");
  return { ...actual, isTauriRuntime: () => true };
});

/**
 * 首页首次预期管理：必须按「本地模型未下载 / 已就绪 / 外部模型」给出不同文案。
 * 只说「开箱即用」而不说要下 1.45 GB、要等十几分钟，用户会在无预期的等待里流失。
 */
describe("FirstRunExpectation", () => {
  const setLocalProvider = () => {
    useSettingsStore.setState((s) => ({
      settings: {
        ...s.settings,
        activeProvider: "local",
        providers: {
          ...s.settings.providers,
          local: {
            ...PROVIDER_PRESETS.local,
            apiKey: "",
            enabled: true,
          },
        },
      },
    }));
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    useModelStore.setState({ state: "absent", tier: "standard" });
    setLocalProvider();
  });

  it("本地模型未下载时告知体积与耗时", () => {
    render(<FirstRunExpectation />);
    const text = screen.getByText(/首次生成前需下载/).textContent ?? "";
    expect(text).toContain(MODEL_REGISTRY.standard.displayName);
    expect(text).toContain(formatModelSize(MODEL_REGISTRY.standard.sizeBytes));
  });

  it("本地模型已下载时告知可直接离线生成", () => {
    useModelStore.setState({ state: "downloaded" });
    render(<FirstRunExpectation />);
    expect(screen.getByText(/已就绪/).textContent).toContain(
      MODEL_REGISTRY.standard.displayName,
    );
  });

  it("切到极速档时展示的是 1B 的体积，不是 2B", () => {
    useModelStore.setState({ tier: "light" });
    render(<FirstRunExpectation />);
    const text = screen.getByText(/首次生成前需下载/).textContent ?? "";
    expect(text).toContain(formatModelSize(MODEL_REGISTRY.light.sizeBytes));
    expect(text).not.toContain(
      formatModelSize(MODEL_REGISTRY.standard.sizeBytes),
    );
  });
});

describe("formatModelSize", () => {
  it("按 GB 保留两位小数", () => {
    expect(formatModelSize(1024 ** 3)).toBe("1.00 GB");
    expect(formatModelSize(1_561_318_368)).toBe("1.45 GB");
  });
});
