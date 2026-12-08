import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  useGenerationFollowStore,
  elapsedSeconds,
  formatElapsed,
} from "@/store/generation-follow";
import { useGenerationProgress } from "@/hooks/use-generation-progress";

/**
 * 逐页生成进度（长任务可见性）。
 *
 * 重点锁两件事：
 * 1. `generatingIndex`（预览跟随）与 `donePages`（进度计数）互不干扰——
 *    二者相差一页，合并成一个字段会让预览在生成中跳到空白页；
 * 2. `endGeneration` 真的把生成期状态清干净——否则下一次生成会接着上次的计数。
 */
describe("generation-follow store", () => {
  beforeEach(() => {
    useGenerationFollowStore.getState().endGeneration();
  });

  it("startGeneration 重置计数与计时", () => {
    useGenerationFollowStore.setState({
      donePages: 7,
      totalPages: 9,
      startedAt: 1,
    });
    useGenerationFollowStore.getState().startGeneration(12);

    const s = useGenerationFollowStore.getState();
    expect(s.donePages).toBe(0);
    expect(s.totalPages).toBe(12);
    expect(s.generatingIndex).toBeNull();
    expect(s.partialText).toBe("");
    expect(s.startedAt).toBeGreaterThan(1);
  });

  it("reportProgress 只推进进度计数，不动预览跟随索引", () => {
    useGenerationFollowStore.getState().startGeneration(10);
    // 模拟预览已跟随到第 3 页（onPageReady 的语义：刚生成完的页）
    act(() => useGenerationFollowStore.getState().setGeneratingIndex(3));
    act(() => useGenerationFollowStore.getState().reportProgress(4, 10));

    const s = useGenerationFollowStore.getState();
    expect(s.donePages).toBe(4);
    expect(s.totalPages).toBe(10);
    // 关键：预览跟随不被进度上报覆盖
    expect(s.generatingIndex).toBe(3);
  });

  it("reportProgress 拒绝负数完成页", () => {
    useGenerationFollowStore.getState().startGeneration(5);
    act(() => useGenerationFollowStore.getState().reportProgress(-3, 5));
    expect(useGenerationFollowStore.getState().donePages).toBe(0);
  });

  it("endGeneration 清空全部生成期状态", () => {
    useGenerationFollowStore.getState().startGeneration(10);
    act(() => useGenerationFollowStore.getState().setGeneratingIndex(2));
    act(() => useGenerationFollowStore.getState().setPartialText("abc"));
    act(() => useGenerationFollowStore.getState().reportProgress(5, 10));

    act(() => useGenerationFollowStore.getState().endGeneration());

    const s = useGenerationFollowStore.getState();
    expect(s).toMatchObject({
      generatingIndex: null,
      partialText: "",
      donePages: 0,
      totalPages: null,
      startedAt: null,
    });
  });
});

describe("elapsedSeconds / formatElapsed", () => {
  it("未开始生成时已用时长为 0", () => {
    expect(elapsedSeconds(null, 9999)).toBe(0);
  });

  it("按整秒向下取整", () => {
    expect(elapsedSeconds(1000, 1000)).toBe(0);
    expect(elapsedSeconds(1000, 2999)).toBe(1);
    expect(elapsedSeconds(1000, 3999)).toBe(2);
  });

  it("时钟回拨不会产出负数", () => {
    expect(elapsedSeconds(5000, 1000)).toBe(0);
  });

  it("格式化为 mm:ss", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(9)).toBe("0:09");
    expect(formatElapsed(65)).toBe("1:05");
    expect(formatElapsed(600)).toBe("10:00");
  });

  it("超过一小时退化为 h:mm:ss", () => {
    expect(formatElapsed(3600)).toBe("1:00:00");
    expect(formatElapsed(3725)).toBe("1:02:05");
  });
});

describe("useGenerationProgress", () => {
  beforeEach(() => {
    useGenerationFollowStore.getState().endGeneration();
  });

  it("未开始生成时回退到通用思考文案", () => {
    const { result } = renderHook(() => useGenerationProgress());
    expect(result.current).toBe("思考中…");
  });

  it("页数未知时显示规划中文案并带耗时", () => {
    act(() => useGenerationFollowStore.getState().startGeneration());
    const { result } = renderHook(() => useGenerationProgress());
    expect(result.current).toContain("正在规划页面结构");
    expect(result.current).toContain("0:00");
  });

  it("页数已知时显示 done/total", () => {
    act(() => {
      const s = useGenerationFollowStore.getState();
      s.startGeneration(10);
      s.reportProgress(4, 10);
    });
    const { result } = renderHook(() => useGenerationProgress());
    expect(result.current).toContain("4/10");
    expect(result.current).not.toContain("正在规划");
  });
});
