import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useUpdateNotice } from "@/hooks/use-update-notice";
import { useToastStore } from "@/store/toast";
import { useSettingsStore } from "@/store/settings";
import { checkForUpdate } from "@/services/updater";

const LAST_CHECK_KEY = "ppt-agent.update.lastCheckAt";
const DAY_MS = 24 * 60 * 60 * 1000;

// mock 函数在工厂内创建再 import 回来用 vi.mocked 取：工厂会被提升到 import 之前，
// 直接引用外层 const 会踩 TDZ，拿到的是另一个实例
vi.mock("@/services/updater", async () => {
  const actual =
    await vi.importActual<typeof import("@/services/updater")>(
      "@/services/updater",
    );
  return {
    ...actual,
    checkForUpdate: vi.fn(),
    // jsdom 没有 window.__TAURI_INTERNALS__，不 mock 的话 hook 会直接早退，
    // 根本测不到节流与提示逻辑
    isTauriRuntime: () => true,
  };
});

const mockedCheck = vi.mocked(checkForUpdate);

/**
 * 启动更新检查。
 *
 * 要锁的是「不要每次启动都打网络」：更新按天粒度发布，启动即查既拖慢启动
 * 又对更新服务器无谓。以及「只提示不自动安装」——安装会重启应用。
 */
describe("useUpdateNotice", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockedCheck.mockReset();
    localStorage.clear();
    useToastStore.setState({ toasts: [] });
    useSettingsStore.getState().setLang("zh");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * 排程并跑完一次启动检查。
   *
   * 用 advanceTimersByTimeAsync 而不是 advance + waitFor：fake timers 下
   * testing-library 的 waitFor 自己也靠 setTimeout 轮询，会和假定时器死锁。
   */
  const runStartupCheck = async () => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });
  };

  it("首次启动会检查并在有新版时提示", async () => {
    mockedCheck.mockResolvedValue({
      status: "available",
      version: "9.9.9",
      notes: "",
      update: {} as never,
    });

    renderHook(() => useUpdateNotice());
    await runStartupCheck();

    const toast = useToastStore.getState().toasts[0];
    expect(toast?.title).toContain("9.9.9");
    expect(toast?.type).toBe("info");
  });

  it("24 小时内不再重复检查", async () => {
    mockedCheck.mockResolvedValue({ status: "up-to-date" });

    const first = renderHook(() => useUpdateNotice());
    await runStartupCheck();
    expect(mockedCheck).toHaveBeenCalledTimes(1);
    first.unmount();

    // 同一天内再启动一次：节流窗口内应当跳过
    renderHook(() => useUpdateNotice());
    await runStartupCheck();
    expect(mockedCheck).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(LAST_CHECK_KEY)).toBeTruthy();
  });

  it("超过 24 小时后重新检查", async () => {
    mockedCheck.mockResolvedValue({ status: "up-to-date" });

    const first = renderHook(() => useUpdateNotice());
    await runStartupCheck();
    expect(mockedCheck).toHaveBeenCalledTimes(1);
    first.unmount();

    // 把上次检查时间推到 25 小时前
    localStorage.setItem(LAST_CHECK_KEY, String(Date.now() - DAY_MS - 1000));

    renderHook(() => useUpdateNotice());
    await runStartupCheck();
    expect(mockedCheck).toHaveBeenCalledTimes(2);
  });

  it("无新版时不弹提示", async () => {
    mockedCheck.mockResolvedValue({ status: "up-to-date" });
    renderHook(() => useUpdateNotice());
    await runStartupCheck();
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it("检查失败时静默，不打扰用户", async () => {
    mockedCheck.mockResolvedValue({ status: "error", message: "offline" });
    renderHook(() => useUpdateNotice());
    await runStartupCheck();
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });
});
