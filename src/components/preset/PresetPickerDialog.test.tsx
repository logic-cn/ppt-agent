import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useToastStore } from "@/store/toast";

vi.mock("@/engine/svg/pipeline", () => ({
  buildDeckSvgs: vi.fn(),
}));

import { buildDeckSvgs } from "@/engine/svg/pipeline";
import { PresetPickerDialog } from "./PresetPickerDialog";

function makeDeckLike(count: number) {
  return {
    id: "x1-temp",
    version: 2,
    title: "t",
    design: {
      mode: "briefing",
      visualStyle: "soft-rounded",
      palette: "business-blue",
    },
    slides: Array.from({ length: count }, (_, i) => ({
      id: `s${i + 1}`,
      layout: "content" as const,
      title: `页 ${i + 1}`,
    })),
    createdAt: 0,
    updatedAt: 0,
  };
}

/** 点第一个模板 → 填主题 → 点「生成大纲」 */
async function pickPresetAndGenerate() {
  const onGenerate = vi.fn();
  render(<PresetPickerDialog open onClose={vi.fn()} onGenerate={onGenerate} />);
  // PresetLibrary 渲染一串模板卡片 button；头部关闭按钮有 aria-label，
  // 模板卡片没有，据此过滤掉它再取第一个。
  const cards = screen
    .getAllByRole("button")
    .filter((b) => !b.getAttribute("aria-label"));
  fireEvent.click(cards[0]);
  const input = screen.getByPlaceholderText(/输入主题/);
  fireEvent.change(input, { target: { value: "测试主题" } });
  fireEvent.click(screen.getByRole("button", { name: /生成大纲/ }));
  return { onGenerate };
}

beforeEach(() => {
  vi.clearAllMocks();
  useToastStore.setState({ toasts: [] });
});

describe("PresetPickerDialog 焦点与关闭", () => {
  it("打开时焦点进入弹窗，关闭后归还触发元素", async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <>
        <button>打开模板</button>
        <PresetPickerDialog
          open={false}
          onClose={onClose}
          onGenerate={vi.fn()}
        />
      </>,
    );
    const trigger = screen.getByRole("button", { name: "打开模板" });
    trigger.focus();

    rerender(
      <>
        <button>打开模板</button>
        <PresetPickerDialog open onClose={onClose} onGenerate={vi.fn()} />
      </>,
    );

    const dialog = screen.getByRole("dialog");
    const panel = dialog.querySelector<HTMLElement>('[tabindex="-1"]')!;
    await waitFor(() => expect(document.activeElement).toBe(panel));

    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // 父组件真正关闭后，焦点应回到触发按钮
    rerender(
      <>
        <button>打开模板</button>
        <PresetPickerDialog
          open={false}
          onClose={onClose}
          onGenerate={vi.fn()}
        />
      </>,
    );
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("Escape 关闭弹窗", () => {
    const onClose = vi.fn();
    render(<PresetPickerDialog open onClose={onClose} onGenerate={vi.fn()} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

/**
 * P0-7 回归守护（审查报告 T-2）：模板生成曾因没传 isolatePageFailures
 * 而让「单页失败 → 整份模板生成中断」。这里锁定必须传 true，
 * 且失败页要合并成一条汇总 Toast（不能 20 页弹 20 条）。
 */
describe("PresetPickerDialog 单页失败隔离（P0-7）", () => {
  it("向 buildDeckSvgs 传入 isolatePageFailures: true", async () => {
    vi.mocked(buildDeckSvgs).mockResolvedValue(makeDeckLike(3) as never);

    await pickPresetAndGenerate();

    await waitFor(() => expect(buildDeckSvgs).toHaveBeenCalled());
    const opts = vi.mocked(buildDeckSvgs).mock.calls[0][2] as {
      isolatePageFailures?: boolean;
      onPageError?: unknown;
    };
    expect(opts.isolatePageFailures).toBe(true);
    expect(typeof opts.onPageError).toBe("function");
  });

  it("多页失败合并成一条汇总 Toast（含页码列表）", async () => {
    vi.mocked(buildDeckSvgs).mockImplementation(
      async (_deck, _design, opts) => {
        // 第 3、5 页（索引 2、4）失败
        opts.onPageError?.(2, new Error("boom"), false);
        opts.onPageError?.(4, new Error("boom"), false);
        return makeDeckLike(5) as never;
      },
    );

    await pickPresetAndGenerate();

    await waitFor(() => {
      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0].type).toBe("warning");
      expect(toasts[0].message).toContain("第 3、5 页");
    });
  });

  it("无失败页时不弹 Toast（不误报）", async () => {
    vi.mocked(buildDeckSvgs).mockResolvedValue(makeDeckLike(3) as never);

    await pickPresetAndGenerate();

    await waitFor(() => expect(buildDeckSvgs).toHaveBeenCalled());
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });
});
