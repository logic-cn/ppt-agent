import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { LocalModelGateCard } from "./local-model-gate-card";
import { useModelStore } from "@/store/model";
import { useSettingsStore } from "@/store/settings";
import { PROVIDER_PRESETS } from "@/types/llm";

vi.mock("@/services/model-manager", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/model-manager")
  >("@/services/model-manager");
  return {
    ...actual,
    downloadModel: vi.fn(async () => {}),
    cancelModelDownload: vi.fn(async () => {}),
  };
});

function setLocalProvider() {
  useSettingsStore.setState((s) => ({
    settings: {
      ...s.settings,
      activeProvider: "local",
      providers: {
        local: { ...PROVIDER_PRESETS.local, apiKey: "", enabled: true },
      },
    },
  }));
}

function setRemoteProvider() {
  useSettingsStore.setState((s) => ({
    settings: {
      ...s.settings,
      activeProvider: "deepseek",
      providers: {
        deepseek: {
          ...PROVIDER_PRESETS.deepseek,
          apiKey: "sk-test",
          enabled: true,
        },
      },
    },
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  useModelStore.setState({
    state: "absent",
    progress: null,
    error: null,
    modelPath: null,
    tier: "standard",
  });
});

describe("LocalModelGateCard（P-03 门控卡片）", () => {
  it("本地 provider 且未下载时显示卡片与三条出路", () => {
    setLocalProvider();
    render(<LocalModelGateCard />);

    expect(screen.getByText("首次使用需下载本地模型")).toBeTruthy();
    // 三条恢复路径必须都在：下载、换档位、改用外部
    expect(screen.getByRole("button", { name: /下载/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /换极速档/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /改用外部大模型/ })).toBeTruthy();
  });

  it("非本地 provider 时不显示（不占空间）", () => {
    setRemoteProvider();
    const { container } = render(<LocalModelGateCard />);
    expect(container.querySelector("[data-model-gate]")).toBeNull();
  });

  it("就绪后自动消失", () => {
    setLocalProvider();
    useModelStore.setState({ state: "loaded", modelPath: "/m.gguf" });
    const { container } = render(<LocalModelGateCard />);
    expect(container.querySelector("[data-model-gate]")).toBeNull();
  });

  it("下载失败时显示重试，且错误原因可见", () => {
    setLocalProvider();
    useModelStore.setState({ state: "error", error: "网络中断" });
    render(<LocalModelGateCard />);

    expect(screen.getByRole("button", { name: /重试/ })).toBeTruthy();
    expect(screen.getByText(/网络中断/)).toBeTruthy();
  });

  it("点击下载会调用 store.download", () => {
    setLocalProvider();
    const download = vi.fn(async () => {});
    useModelStore.setState({ download });
    render(<LocalModelGateCard />);

    fireEvent.click(screen.getByRole("button", { name: /下载/ }));
    expect(download).toHaveBeenCalled();
  });

  it("「改用外部大模型」会派发打开设置事件（不是死入口）", () => {
    setLocalProvider();
    const onOpenSettings = vi.fn();
    window.addEventListener("ppt-agent:open-settings", onOpenSettings);
    render(<LocalModelGateCard />);

    fireEvent.click(screen.getByRole("button", { name: /改用外部大模型/ }));
    expect(onOpenSettings).toHaveBeenCalled();

    window.removeEventListener("ppt-agent:open-settings", onOpenSettings);
  });

  it("下载中显示进度与取消按钮", () => {
    setLocalProvider();
    useModelStore.setState({
      state: "downloading",
      progress: {
        downloaded: 500,
        total: 1000,
        phase: "downloading",
        sourceIndex: 0,
      },
    });
    render(<LocalModelGateCard />);

    expect(screen.getByText(/50%/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /取消/ })).toBeTruthy();
  });
});
