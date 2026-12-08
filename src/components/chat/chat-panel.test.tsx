import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { Deck, Slide } from "@/types/deck";
import type { DeckPatch } from "@/services/deck-patch/types";
import { useDeckStore } from "@/store/deck";
import { useQualityStore } from "@/store/quality";
import { useToastStore } from "@/store/toast";
import type { GenerationOptions } from "@/types/generation";

vi.mock("@/engine/svg/pipeline", () => ({
  buildDeckSvgs: vi.fn(async () => ({
    deck: {
      id: "x1-temp",
      slides: [],
    },
    slides: [],
  })),
}));
vi.mock("@/services/deck-patch/ai", () => ({
  generateDeckPatches: vi.fn(),
}));
vi.mock("@/services/deck-patch/apply", () => ({
  applyDeckPatches: vi.fn(),
}));
vi.mock("@/services/generation/first-page-gate", () => ({
  runFirstPageGate: vi.fn(() => []),
}));

import { buildDeckSvgs } from "@/engine/svg/pipeline";
import { generateDeckPatches } from "@/services/deck-patch/ai";
import { applyDeckPatches } from "@/services/deck-patch/apply";
import { runFirstPageGate } from "@/services/generation/first-page-gate";
import { ChatPanel } from "./chat-panel";

function makeDeck(slides: Slide[] = []): Deck {
  return {
    id: "test-deck",
    version: 2,
    title: "测试演示",
    design: {
      mode: "briefing",
      visualStyle: "soft-rounded",
      palette: "business-blue",
    },
    slides,
    createdAt: 0,
    updatedAt: 0,
  };
}

function slide(id: string): Slide {
  return { id, layout: "content", title: `标题 ${id}` };
}

beforeEach(() => {
  vi.clearAllMocks();
  useDeckStore.setState({ deck: null, past: [], future: [], dirty: false });
  useQualityStore.setState({ report: null, pendingRules: undefined });
  useToastStore.setState({ toasts: [] });
});

describe("ChatPanel 主题生成分支", () => {
  it("主题请求走 buildDeckSvgs 并输出页数摘要", async () => {
    useDeckStore.setState({ deck: makeDeck([slide("s1")]) });
    vi.mocked(buildDeckSvgs).mockResolvedValue({
      deck: makeDeck([slide("s1"), slide("s2")]),
      slides: [slide("s1"), slide("s2")],
    } as never);

    render(<ChatPanel />);
    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, {
      target: { value: "生成一份关于 AI 行业的 PPT" },
    });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(buildDeckSvgs).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(screen.getByText(/已生成.*2.*页大纲/)).toBeTruthy();
    });
  });

  it("非主题请求不触发 buildDeckSvgs", async () => {
    useDeckStore.setState({ deck: makeDeck([slide("s1")]) });
    render(<ChatPanel />);
    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, { target: { value: "你好" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(buildDeckSvgs).not.toHaveBeenCalled();
    });
  });
});

describe("ChatPanel patch 确认流", () => {
  it("修改指令生成 patches 并展示摘要与确认按钮", async () => {
    const deck = makeDeck([slide("s1")]);
    useDeckStore.setState({ deck });
    const patches: DeckPatch[] = [{ op: "set_deck_title", title: "新标题" }];
    vi.mocked(generateDeckPatches).mockResolvedValue(patches);

    render(<ChatPanel />);
    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, { target: { value: "把标题改成新标题" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(generateDeckPatches).toHaveBeenCalledWith(
        expect.objectContaining({ userRequest: "把标题改成新标题" }),
      );
    });
    await waitFor(() => {
      expect(screen.getByText(/检测到.*1.*个操作/)).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: "应用修改" })).toBeTruthy();
  });

  it("点击应用修改后调用 applyDeckPatches 并提示成功", async () => {
    const deck = makeDeck([slide("s1")]);
    useDeckStore.setState({ deck });
    vi.mocked(generateDeckPatches).mockResolvedValue([
      { op: "set_deck_title", title: "新标题" },
    ]);
    vi.mocked(applyDeckPatches).mockImplementation((d, patches) => ({
      deck: { ...d, title: (patches[0] as { title: string }).title },
      applied: [
        { op: "set_deck_title", title: "新标题", description: "重命名标题" },
      ],
      warnings: [],
    }));

    render(<ChatPanel />);
    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, { target: { value: "把标题改成新标题" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "应用修改" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "应用修改" }));

    await waitFor(() => {
      expect(applyDeckPatches).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(screen.getByText(/已应用修改/)).toBeTruthy();
    });
    expect(useDeckStore.getState().deck!.title).toBe("新标题");
  });

  it("无 patch 时提示无需修改", async () => {
    useDeckStore.setState({ deck: makeDeck([slide("s1")]) });
    vi.mocked(generateDeckPatches).mockResolvedValue([]);

    render(<ChatPanel />);
    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, { target: { value: "帮我检查一下" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByText(/当前没有需要修改的内容/)).toBeTruthy();
    });
  });
});

/**
 * 建议过期后的重算。
 *
 * 此前的行为是：用户手改一页 → patch 按钮直接消失（dismissPatches），
 * 建议连同用户的编辑意图一起丢掉，没有出路。现在改为给「重算」。
 * 这段逻辑有四个分支，之前零测试覆盖。
 */
describe("ChatPanel 过期建议重算", () => {
  /**
   * 先生成一批 patch，再把 deck 改一个版本让建议过期。
   *
   * patch 必须用 update_slide / replace_slide：patchBlocked 只对整页覆盖类
   * op 生效——deck 级改标题不受单页编辑影响，用 set_deck_title 永远不会过期。
   */
  const pagePatch: DeckPatch = {
    op: "update_slide",
    slideId: "s1",
    patch: { title: "建议里的标题" },
  };

  async function renderStalePatches() {
    useDeckStore.setState({ deck: makeDeck([slide("s1")]) });
    vi.mocked(generateDeckPatches).mockResolvedValue([pagePatch]);

    render(<ChatPanel />);
    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, { target: { value: "把第一页标题改一下" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "应用修改" })).toBeTruthy();
    });

    // 用户手改：updatedAt 前进，旧建议就此过期
    useDeckStore.setState((s) => ({
      deck: s.deck
        ? { ...s.deck, title: "用户改过了", updatedAt: 999 }
        : s.deck,
    }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /基于当前版本重算/ }),
      ).toBeTruthy();
    });
  }

  it("过期后重算出 patch 时就地替掉旧建议，应用按钮回来", async () => {
    await renderStalePatches();

    // 重算时返回一批新 patch
    vi.mocked(generateDeckPatches).mockResolvedValue([
      { op: "update_slide", slideId: "s1", patch: { title: "重算后的标题" } },
    ]);
    fireEvent.click(screen.getByRole("button", { name: /基于当前版本重算/ }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "应用修改" })).toBeTruthy();
    });
  });

  it("重算后已无 patch 时收起建议并告知无需修改", async () => {
    await renderStalePatches();

    vi.mocked(generateDeckPatches).mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: /基于当前版本重算/ }));

    await waitFor(() => {
      expect(screen.getByText(/当前没有需要修改的内容/)).toBeTruthy();
    });
    // 建议收起，不能再留着让用户白点
    expect(
      screen.queryByRole("button", { name: /基于当前版本重算/ }),
    ).toBeNull();
  });

  it("重算失败时不静默，在聊天流里给出原因", async () => {
    await renderStalePatches();

    vi.mocked(generateDeckPatches).mockRejectedValue(new Error("模型挂了"));
    fireEvent.click(screen.getByRole("button", { name: /基于当前版本重算/ }));

    // 失败必须可见：否则用户点了按钮什么都不发生，与「无数据可用」无法区分
    await waitFor(() => {
      expect(screen.getByText(/重算失败/)).toBeTruthy();
    });
    expect(screen.getByText(/模型挂了/)).toBeTruthy();
  });
});

describe("ChatPanel 生成设置（路线图 §7.3）", () => {
  it("生成参数与界面语言映射随主题请求传入 buildDeckSvgs", async () => {
    useDeckStore.setState({ deck: makeDeck([slide("s1")]) });
    vi.mocked(buildDeckSvgs).mockResolvedValue({
      deck: makeDeck([slide("s1")]),
      slides: [slide("s1")],
    } as never);

    render(<ChatPanel />);
    // 展开「选项」面板并设置场景/受众/页数
    fireEvent.click(screen.getByText("选项"));
    fireEvent.change(screen.getAllByRole("combobox")[0], {
      target: { value: "pitch" },
    });
    fireEvent.change(screen.getByPlaceholderText(/投资人、新员工/), {
      target: { value: "投资人" },
    });
    fireEvent.change(screen.getByLabelText("页数"), {
      target: { value: "12" },
    });

    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, {
      target: { value: "生成一份关于 AI 行业的 PPT" },
    });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(buildDeckSvgs).toHaveBeenCalled();
    });
    const callOpts = vi.mocked(buildDeckSvgs).mock.calls[0][2] as {
      options: GenerationOptions;
    };
    expect(callOpts.options).toMatchObject({
      scenario: "pitch",
      audience: "投资人",
      pageCount: 12,
      language: "zh-CN",
    });
  });

  it("未设置任何选项时仅注入界面语言", async () => {
    useDeckStore.setState({ deck: makeDeck([slide("s1")]) });
    vi.mocked(buildDeckSvgs).mockResolvedValue({
      deck: makeDeck([slide("s1")]),
      slides: [slide("s1")],
    } as never);

    render(<ChatPanel />);
    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, {
      target: { value: "生成一份关于 AI 行业的 PPT" },
    });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(buildDeckSvgs).toHaveBeenCalled();
    });
    const callOpts = vi.mocked(buildDeckSvgs).mock.calls[0][2] as {
      options: GenerationOptions;
    };
    expect(callOpts.options).toEqual({ language: "zh-CN" });
  });
});

/**
 * P0-7 回归守护（审查报告 T-2）：隔离机制曾因三个生产调用方都没传
 * `isolatePageFailures` 而是死代码。这组测试锁定「聊天面板必须传 true
 * 并接住 onPageError」，一旦有人删掉这两个选项就会变红。
 */
describe("ChatPanel 单页失败隔离（P0-7）", () => {
  it("主题生成时向 buildDeckSvgs 传入 isolatePageFailures: true", async () => {
    useDeckStore.setState({ deck: makeDeck([slide("s1")]) });
    vi.mocked(buildDeckSvgs).mockResolvedValue({
      deck: makeDeck([slide("s1")]),
      slides: [slide("s1")],
    } as never);

    render(<ChatPanel />);
    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, {
      target: { value: "生成一份关于 AI 行业的 PPT" },
    });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(buildDeckSvgs).toHaveBeenCalled();
    });
    const callOpts = vi.mocked(buildDeckSvgs).mock.calls[0][2] as {
      isolatePageFailures?: boolean;
      onPageError?: unknown;
    };
    expect(callOpts.isolatePageFailures).toBe(true);
    expect(typeof callOpts.onPageError).toBe("function");
  });

  it("onPageError 触发时给用户一条带页码的 warning Toast", async () => {
    useDeckStore.setState({ deck: makeDeck([slide("s1")]) });
    vi.mocked(buildDeckSvgs).mockImplementation(
      async (_deck, _design, opts) => {
        // 模拟第 2 页（索引 1）失败、其余页正常返回
        opts.onPageError?.(1, new Error("token 耗尽"), false);
        return {
          deck: makeDeck([slide("s1"), slide("s2")]),
          slides: [slide("s1"), slide("s2")],
        } as never;
      },
    );

    render(<ChatPanel />);
    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, {
      target: { value: "生成一份关于 AI 行业的 PPT" },
    });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0].type).toBe("warning");
      expect(toasts[0].title).toContain("第 2 页");
    });
  });
});

/**
 * 首屏门防御（lead 要求固化，2026-11-10）。
 *
 * 隔离模式下首屏可能生成失败、留下没有 svg 的占位页。此时若照常跑
 * runFirstPageGate，风格检查是在检查一张空页——必然误报 hard 告警，
 * 而用户真正需要看到的是「第 1 页生成失败」那条 Toast。
 */
describe("ChatPanel 首屏失败时跳过首屏风格门", () => {
  it("首屏（index 0）失败时不调用 runFirstPageGate", async () => {
    vi.mocked(runFirstPageGate).mockClear();
    useDeckStore.setState({ deck: makeDeck([slide("s1")]) });
    vi.mocked(buildDeckSvgs).mockImplementation(
      async (_deck, _design, opts) => {
        // 模拟首屏失败，其余页正常
        opts.onPageError?.(0, new Error("首屏超时"), false);
        return {
          deck: makeDeck([slide("s1"), slide("s2")]),
          slides: [slide("s1"), slide("s2")],
        } as never;
      },
    );

    render(<ChatPanel />);
    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, {
      target: { value: "生成一份关于 AI 行业的 PPT" },
    });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(buildDeckSvgs).toHaveBeenCalled());
    // 等生成流程跑完（页数摘要出现）
    await waitFor(() => {
      expect(screen.getByText(/已生成.*2.*页大纲/)).toBeTruthy();
    });

    expect(runFirstPageGate).not.toHaveBeenCalled();
  });

  it("首屏正常时仍然跑首屏门（防御不能把正常路径关掉）", async () => {
    vi.mocked(runFirstPageGate).mockClear();
    useDeckStore.setState({ deck: makeDeck([slide("s1")]) });
    vi.mocked(buildDeckSvgs).mockResolvedValue({
      deck: makeDeck([slide("s1"), slide("s2")]),
      slides: [slide("s1"), slide("s2")],
    } as never);

    render(<ChatPanel />);
    const input = screen.getByPlaceholderText(/输入指令/);
    fireEvent.change(input, {
      target: { value: "生成一份关于 AI 行业的 PPT" },
    });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(buildDeckSvgs).toHaveBeenCalled());
    await waitFor(() => {
      expect(screen.getByText(/已生成.*2.*页大纲/)).toBeTruthy();
    });

    expect(runFirstPageGate).toHaveBeenCalled();
  });
});

/**
 * 读屏可访问性（P1-5）：AI 对话区必须有 live region。
 *
 * 背景：原先 grep `aria-live` / `role="log"` / `role="status"` 在 chat-panel 里
 * 零命中——流式生成的回复与生成状态对读屏用户完全不可感知。
 * 这里锁住两个关键语义，防止后续重构时被误删（aria 属性极易在 JSX 重排中丢失）：
 *   - 消息列表 role="log" + aria-live="polite" + aria-relevant="additions"
 *     （polite 不打断朗读；additions 避免流式逐 token 变更把读屏刷屏）
 *   - 生成状态 role="status"
 */
describe("ChatPanel 读屏可访问性", () => {
  beforeEach(() => {
    useDeckStore.setState({ deck: null });
    useQualityStore.setState({ report: null });
    useToastStore.setState({ toasts: [] });
  });

  it("消息列表是 role=log 且 aria-live=polite（流式不刷屏）", () => {
    const { container } = render(<ChatPanel />);
    const log = container.querySelector('[role="log"]');
    expect(log).toBeTruthy();
    expect(log!.getAttribute("aria-live")).toBe("polite");
    // 只播报新增消息，不随流式文本变更反复播报
    expect(log!.getAttribute("aria-relevant")).toBe("additions");
    // live region 需要有可访问名称，否则读屏只会念「日志」
    expect(log!.getAttribute("aria-label")).toBeTruthy();
  });

  it("不使用 assertive（会打断用户当前朗读）", () => {
    const { container } = render(<ChatPanel />);
    expect(container.querySelector('[aria-live="assertive"]')).toBeNull();
  });
});
