import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Deck, Slide } from "@/types/deck";
import { DEFAULT_DESIGN, type DesignLock } from "@/types/design";
import { SLIDE_LAYOUTS, isSlideLayout } from "@/types/layouts";
import {
  ROLE_TO_LAYOUT,
  SEMANTIC_ROLES,
  semanticRoleToLayout,
} from "@/types/page-plan";
import { slideSchema } from "@/services/storage/deck-schema";
import { buildDeckSvgs, buildDeckSvgsDetailed } from "./pipeline";

const DESIGN: DesignLock = DEFAULT_DESIGN;

function makeDeck(slides: Slide[]): Deck {
  return {
    id: "deck1",
    version: 2,
    title: "测试",
    design: DESIGN,
    slides,
    createdAt: 1,
    updatedAt: 1,
  };
}

function makeSlide(id: string): Slide {
  return { id, layout: "content", title: `页 ${id}` };
}

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect x="0" y="0" width="100" height="50" fill="#111"/></svg>`;

describe("buildDeckSvgs", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("写回新 svg 时清除该页的 svgStale 标记", async () => {
    const deck = makeDeck([
      { ...makeSlide("a"), svg: "<svg>old</svg>", svgStale: true },
    ]);

    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([{ role: "content", title: "T1", intent: "i" }]);
    const svgMock = vi
      .spyOn(await import("./executor"), "generateDeckSvgs")
      .mockResolvedValue([{ index: 0, role: "content", svg: SVG }]);

    const result = await buildDeckSvgs(deck, DESIGN, { topic: "t" });

    expect(result.slides[0].svg).toBe(SVG);
    expect(result.slides[0].svgStale).toBe(false);
    // 入参不被修改
    expect(deck.slides[0].svgStale).toBe(true);

    planMock.mockRestore();
    svgMock.mockRestore();
  });

  it("按 plan 数量把 svg 写回对应 slide，且不修改入参", async () => {
    const deck = makeDeck([makeSlide("a"), makeSlide("b"), makeSlide("c")]);

    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([
        { role: "cover", title: "T1", intent: "i1" },
        { role: "content", title: "T2", intent: "i2" },
        { role: "closing", title: "T3", intent: "i3" },
      ]);
    const svgMock = vi
      .spyOn(await import("./executor"), "generateDeckSvgs")
      .mockResolvedValue([
        {
          index: 0,
          role: "cover",
          svg: `<svg viewBox="0 0 1280 720">${1}</svg>`,
        },
        {
          index: 1,
          role: "content",
          svg: `<svg viewBox="0 0 1280 720">${2}</svg>`,
        },
        {
          index: 2,
          role: "closing",
          svg: `<svg viewBox="0 0 1280 720">${3}</svg>`,
        },
      ]);

    const result = await buildDeckSvgs(deck, DESIGN, { topic: "t" });

    expect(result.slides).toHaveLength(3);
    expect(result.slides[0].svg).toContain("0 0 1280 720");
    expect(result.slides[1].svg).toContain("0 0 1280 720");
    expect(result.slides[2].svg).toContain("0 0 1280 720");
    // 原 deck 未被修改
    expect(deck.slides[0].svg).toBeUndefined();
    expect(result).not.toBe(deck);
    expect(result.slides[0]).not.toBe(deck.slides[0]);

    planMock.mockRestore();
    svgMock.mockRestore();
  });

  it("deck 无 slides 时按 plan 新建带 svg 的 slide", async () => {
    const deck = makeDeck([]);

    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([
        { role: "cover", title: "封面", intent: "i" },
        { role: "closing", title: "结尾", intent: "i" },
      ]);
    const svgMock = vi
      .spyOn(await import("./executor"), "generateDeckSvgs")
      .mockResolvedValue([
        { index: 0, role: "cover", svg: SVG },
        { index: 1, role: "closing", svg: SVG },
      ]);

    const result = await buildDeckSvgs(deck, DESIGN, { topic: "t" });

    expect(result.slides).toHaveLength(2);
    expect(result.slides[0].title).toBe("封面");
    expect(result.slides[0].svg).toBe(SVG);
    expect(result.slides[1].layout).toBe("closing");

    planMock.mockRestore();
    svgMock.mockRestore();
  });

  it("deck slides 多于 plan 时保留多出的 slide（仅覆盖前 N 页）", async () => {
    const extra: Slide = { id: "x", layout: "content", title: "多余页" };
    const deck = makeDeck([makeSlide("a"), makeSlide("b"), extra]);

    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([
        { role: "content", title: "T1", intent: "i" },
        { role: "content", title: "T2", intent: "i" },
      ]);
    const svgMock = vi
      .spyOn(await import("./executor"), "generateDeckSvgs")
      .mockResolvedValue([
        { index: 0, role: "content", svg: SVG },
        { index: 1, role: "content", svg: SVG },
      ]);

    const result = await buildDeckSvgs(deck, DESIGN, { topic: "t" });

    expect(result.slides).toHaveLength(3);
    expect(result.slides[2].id).toBe("x");
    expect(result.slides[2].svg).toBeUndefined();

    planMock.mockRestore();
    svgMock.mockRestore();
  });

  it("未传 topic 时从 deck.title 派生", async () => {
    const deck = makeDeck([makeSlide("a")]);

    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockImplementation(async (args) => {
        expect(args.topic).toBe(deck.title);
        return [{ role: "content", title: "T", intent: "i" }];
      });
    const svgMock = vi
      .spyOn(await import("./executor"), "generateDeckSvgs")
      .mockResolvedValue([{ index: 0, role: "content", svg: SVG }]);

    await buildDeckSvgs(deck, DESIGN, {} as never);

    expect(planMock).toHaveBeenCalled();

    planMock.mockRestore();
    svgMock.mockRestore();
  });

  it("传递 onProgress 回调给 executor", async () => {
    const deck = makeDeck([makeSlide("a")]);
    const onProgress = vi.fn();

    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([{ role: "content", title: "T", intent: "i" }]);
    const svgMock = vi
      .spyOn(await import("./executor"), "generateDeckSvgs")
      .mockImplementation(async (_plan, _spec, opts) => {
        opts?.onProgress?.(1, 1);
        return [{ index: 0, role: "content", svg: SVG }];
      });

    await buildDeckSvgs(deck, DESIGN, { topic: "t", onProgress });

    expect(onProgress).toHaveBeenCalledWith(1, 1);

    planMock.mockRestore();
    svgMock.mockRestore();
  });

  it("isolatePageFailures：单页失败不中断，保留旧 svg 并回传失败页", async () => {
    const deck = makeDeck([
      { ...makeSlide("a"), svg: "<svg>old-a</svg>" },
      { ...makeSlide("b"), svg: "<svg>old-b</svg>" },
    ]);

    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([
        { role: "content", title: "T0", intent: "i0" },
        { role: "content", title: "T1", intent: "i1" },
      ]);
    const genMock = vi
      .spyOn(await import("./executor"), "generateSlideSvg")
      .mockImplementation(async (opts) => {
        if (opts.pageIndex === 0) throw new Error("token 耗尽");
        return `<svg viewBox="0 0 1280 720"><text>${opts.plan.title}</text></svg>`;
      });
    const onPageError = vi.fn();

    const result = await buildDeckSvgsDetailed(deck, DESIGN, {
      topic: "t",
      isolatePageFailures: true,
      onPageError,
    });

    // 第 0 页失败（保留旧 svg），第 1 页成功
    expect(result.failedPages).toEqual([0]);
    expect(onPageError).toHaveBeenCalledTimes(1);
    expect(onPageError).toHaveBeenCalledWith(0, expect.any(Error), true);
    expect(result.deck.slides[0].svg).toBe("<svg>old-a</svg>");
    expect(result.deck.slides[1].svg).toContain(">T1<");

    planMock.mockRestore();
    genMock.mockRestore();
  });

  it("isolatePageFailures：已有 slide 无旧 svg 时失败按未保留旧 svg 回传", async () => {
    const deck = makeDeck([makeSlide("a")]);

    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([
        { role: "content", title: "T0", intent: "i0" },
        { role: "content", title: "T1", intent: "i1" },
      ]);
    const genMock = vi
      .spyOn(await import("./executor"), "generateSlideSvg")
      .mockImplementation(async () => {
        throw new Error("token 耗尽");
      });
    const onPageError = vi.fn();

    const result = await buildDeckSvgsDetailed(deck, DESIGN, {
      topic: "t",
      isolatePageFailures: true,
      onPageError,
    });

    expect(result.failedPages).toEqual([0, 1]);
    expect(onPageError).toHaveBeenCalledWith(0, expect.any(Error), false);

    planMock.mockRestore();
    genMock.mockRestore();
  });

  it("isolatePageFailures：空 deck 下失败页以无 svg 占位并回传", async () => {
    const deck = makeDeck([]);

    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([
        { role: "content", title: "T0", intent: "i0" },
        { role: "content", title: "T1", intent: "i1" },
      ]);
    const generateMock = vi
      .spyOn(await import("./executor"), "generateSlideSvg")
      .mockImplementation(async (opts) => {
        if (opts.pageIndex === 1) throw new Error("越界");
        return `<svg viewBox="0 0 1280 720"><text>页${opts.pageIndex}</text></svg>`;
      });

    const result = await buildDeckSvgsDetailed(deck, DESIGN, {
      topic: "t",
      isolatePageFailures: true,
    });

    expect(result.failedPages).toEqual([1]);
    expect(result.deck.slides).toHaveLength(2);
    expect(result.deck.slides[0].svg).toBeDefined();
    // 失败页被初始化但无 svg，留待用户手动重画
    expect(result.deck.slides[1].svg).toBeUndefined();
    expect(result.deck.slides[1].layout).toBe("content");
    expect(result.deck.slides[1].title).toBe("T1");

    planMock.mockRestore();
    generateMock.mockRestore();
  });
});

/**
 * P0-2 回归守护（审查报告 T-8）：pipeline 曾用
 * `pages[i].role as Slide["layout"]` 硬转写回 slide，而 SemanticRole 含
 * comparison/process 这两个 SlideLayout 里不存在的值，产生运行时非法枚举。
 * 修复方式是显式映射表 ROLE_TO_LAYOUT + semanticRoleToLayout 兜底。
 *
 * 下面这组测试的价值在于「遍历全集」：将来往 SemanticRole 或 SLIDE_LAYOUTS
 * 里加成员时，若有人把映射改回类型断言，这里会立刻变红。
 */
describe("P0-2 回归：语义角色 → 布局映射必须是合法布局", () => {
  it.each(SEMANTIC_ROLES)("语义角色 %s 映射到合法 SlideLayout", (role) => {
    const layout = semanticRoleToLayout(role);
    expect(isSlideLayout(layout)).toBe(true);
  });

  it("ROLE_TO_LAYOUT 完整覆盖 SEMANTIC_ROLES（无遗漏、无多余）", () => {
    const mapped = Object.keys(ROLE_TO_LAYOUT).sort();
    const expected = [...SEMANTIC_ROLES].sort();
    expect(mapped).toEqual(expected);
  });

  it("comparison → two-column、process → content（原始 bug 的两个触发值）", () => {
    // 这两个角色在 SlideLayout 中没有同名布局，正是旧代码类型断言翻车的地方
    expect(semanticRoleToLayout("comparison")).toBe("two-column");
    expect(semanticRoleToLayout("process")).toBe("content");
  });

  it("未知/非法 role 兜底为 content，不抛错也不产出非法值", () => {
    for (const bogus of ["", "unknown", "COVER", "two-column", "closing "]) {
      const layout = semanticRoleToLayout(bogus);
      expect(layout).toBe("content");
      expect(isSlideLayout(layout)).toBe(true);
    }
  });

  // 回归：semanticRoleToLayout 必须只认自有属性。
  // 历史缺陷：原实现 `ROLE_TO_LAYOUT[role] ?? "content"`，`??` 只兜 null/undefined，
  // 兜不住对象原型链上的继承属性——role 为 "toString"/"constructor"/"valueOf"
  // 等原型键时返回的是**函数对象**，会被当作 layout 写进 slide，污染持久化数据。
  // 端侧小模型确实会产出畸形 JSON，所以这不是纯理论风险。
  // 已改用 Object.hasOwn 修复；本用例锁住它不再复发。
  it("原型链键名不得穿透映射表（只认自有属性）", () => {
    for (const bogus of ["toString", "constructor", "valueOf", "__proto__"]) {
      const layout = semanticRoleToLayout(bogus);
      expect(
        isSlideLayout(layout),
        `role="${bogus}" 映射出了非法布局：${String(layout)}`,
      ).toBe(true);
      expect(layout).toBe("content");
    }
  });

  it("SLIDE_LAYOUTS 每一项都能通过 deck schema 校验（单一事实源未分叉）", () => {
    // P0-1 的复发形态是「新增布局漏改某个消费者」，这里锁住 schema 侧
    for (const layout of SLIDE_LAYOUTS) {
      const result = slideSchema.safeParse({
        id: "s1",
        layout,
        title: "T",
      });
      expect(result.success, `布局 ${layout} 未通过 slideSchema`).toBe(true);
    }
  });

  it("pipeline 写回的 slide.layout 一律合法（comparison/process 全链路）", async () => {
    const deck = makeDeck([]);
    const plan = [
      { role: "comparison" as const, title: "对比", intent: "i" },
      { role: "process" as const, title: "流程", intent: "i" },
      { role: "metrics" as const, title: "数字", intent: "i" },
      { role: "quote" as const, title: "金句", intent: "i" },
      { role: "timeline" as const, title: "时间线", intent: "i" },
    ];

    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue(plan);
    const svgMock = vi
      .spyOn(await import("./executor"), "generateDeckSvgs")
      .mockResolvedValue(
        plan.map((p, index) => ({ index, role: p.role, svg: SVG })),
      );

    const result = await buildDeckSvgs(deck, DESIGN, { topic: "t" });

    expect(result.slides).toHaveLength(plan.length);
    for (const slide of result.slides) {
      expect(isSlideLayout(slide.layout), `非法 layout: ${slide.layout}`).toBe(
        true,
      );
    }
    // 语义化角色映射到对应布局，不被压平成 content
    expect(result.slides[0].layout).toBe("two-column");
    expect(result.slides[1].layout).toBe("content");
    expect(result.slides[2].layout).toBe("metrics");
    expect(result.slides[3].layout).toBe("quote");
    expect(result.slides[4].layout).toBe("timeline");

    planMock.mockRestore();
    svgMock.mockRestore();
  });
});

/**
 * P0-7 隔离语义（本次修复的核心不变量）。
 *
 * 隔离机制一度是死代码；把它接到生产路径时，**不能**用「裸逐页循环」实现，
 * 否则每次正常生成都会失去 early gate 跨页一致性门与连续正文页版式轮换。
 * 下面几条锁定：成功路径仍走完整三阶段管线，仅真失败时才退化为逐页补齐。
 */
describe("P0-7 隔离语义：成功路径不牺牲生成质量", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("全页成功时调用 generateDeckSvgs（三阶段管线），不退化逐页调用", async () => {
    const deck = makeDeck([]);
    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([
        { role: "content", title: "T0", intent: "i" },
        { role: "content", title: "T1", intent: "i" },
      ]);
    const deckMock = vi
      .spyOn(await import("./executor"), "generateDeckSvgs")
      .mockResolvedValue([
        { index: 0, role: "content", svg: SVG },
        { index: 1, role: "content", svg: SVG },
      ]);
    const pageMock = vi.spyOn(await import("./executor"), "generateSlideSvg");

    const result = await buildDeckSvgsDetailed(deck, DESIGN, {
      topic: "t",
      isolatePageFailures: true,
    });

    // 关键：正常路径必须走 generateDeckSvgs（含 early gate + 版式轮换）
    expect(deckMock).toHaveBeenCalledTimes(1);
    expect(pageMock).not.toHaveBeenCalled();
    expect(result.failedPages).toEqual([]);
    expect(result.deck.slides).toHaveLength(2);

    planMock.mockRestore();
    deckMock.mockRestore();
    pageMock.mockRestore();
  });

  it("管线中途失败：已生成页复用，失败页隔离，其余页补齐返回", async () => {
    const deck = makeDeck([]);
    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([
        { role: "content", title: "T0", intent: "i" },
        { role: "content", title: "T1", intent: "i" },
        { role: "content", title: "T2", intent: "i" },
      ]);
    const deckMock = vi
      .spyOn(await import("./executor"), "generateDeckSvgs")
      .mockImplementation(async (_plan, _spec, opts) => {
        // 三阶段管线在第 0 页成功后于第 1 页抛错
        opts?.onPageReady?.(0, SVG);
        throw new Error("第 1 页 token 耗尽");
      });
    const pageMock = vi
      .spyOn(await import("./executor"), "generateSlideSvg")
      .mockImplementation(async (opts) => {
        if (opts.pageIndex === 1) throw new Error("仍然失败");
        return `<svg viewBox="0 0 1280 720"><text>T${opts.pageIndex}</text></svg>`;
      });
    const onPageError = vi.fn();

    const result = await buildDeckSvgsDetailed(deck, DESIGN, {
      topic: "t",
      isolatePageFailures: true,
      onPageError,
    });

    expect(result.failedPages).toEqual([1]);
    expect(onPageError).toHaveBeenCalledWith(1, expect.any(Error), false);
    // 第 0 页复用（不重复生成），第 2 页补齐
    expect(result.deck.slides[0].svg).toBe(SVG);
    expect(result.deck.slides[2].svg).toContain("T2");
    // 失败页留空占位，标题仍从 plan 派生
    expect(result.deck.slides[1].svg).toBeUndefined();
    expect(result.deck.slides[1].title).toBe("T1");
    // 第 0 页不得被重复生成（省 token）
    expect(pageMock.mock.calls.map((c) => c[0].pageIndex).sort()).toEqual([
      1, 2,
    ]);

    planMock.mockRestore();
    deckMock.mockRestore();
    pageMock.mockRestore();
  });

  it("用户取消仍抛 AbortError，不被当作单页失败吞掉", async () => {
    const deck = makeDeck([]);
    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([{ role: "content", title: "T0", intent: "i" }]);
    const deckMock = vi
      .spyOn(await import("./executor"), "generateDeckSvgs")
      .mockRejectedValue(new DOMException("Aborted", "AbortError"));
    const pageMock = vi.spyOn(await import("./executor"), "generateSlideSvg");
    const onPageError = vi.fn();

    await expect(
      buildDeckSvgsDetailed(deck, DESIGN, {
        topic: "t",
        isolatePageFailures: true,
        onPageError,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });

    // 取消不得退化成「逐页补齐」继续烧 token，也不得误报单页失败
    expect(pageMock).not.toHaveBeenCalled();
    expect(onPageError).not.toHaveBeenCalled();

    planMock.mockRestore();
    deckMock.mockRestore();
    pageMock.mockRestore();
  });

  it("失败页有旧 svg 时保留旧内容并回传 keptOldSvg=true", async () => {
    const deck = makeDeck([
      { ...makeSlide("a"), svg: "<svg>old-a</svg>" },
      { ...makeSlide("b"), svg: "<svg>old-b</svg>" },
    ]);
    const planMock = vi
      .spyOn(await import("@/services/outline"), "generatePagePlan")
      .mockResolvedValue([
        { role: "content", title: "T0", intent: "i" },
        { role: "content", title: "T1", intent: "i" },
      ]);
    const deckMock = vi
      .spyOn(await import("./executor"), "generateDeckSvgs")
      .mockRejectedValue(new Error("全挂了"));
    const pageMock = vi
      .spyOn(await import("./executor"), "generateSlideSvg")
      .mockRejectedValue(new Error("全挂了"));
    const onPageError = vi.fn();

    const result = await buildDeckSvgsDetailed(deck, DESIGN, {
      topic: "t",
      isolatePageFailures: true,
      onPageError,
    });

    expect(result.failedPages).toEqual([0, 1]);
    expect(onPageError).toHaveBeenCalledWith(0, expect.any(Error), true);
    expect(onPageError).toHaveBeenCalledWith(1, expect.any(Error), true);
    // 旧 svg 一律保留（不因失败被清空）
    expect(result.deck.slides[0].svg).toBe("<svg>old-a</svg>");
    expect(result.deck.slides[1].svg).toBe("<svg>old-b</svg>");

    planMock.mockRestore();
    deckMock.mockRestore();
    pageMock.mockRestore();
  });
});

/**
 * 固化「部分页失败」成为正常路径后的下游健壮性（lead 要求，2026-11-10）。
 *
 * 隔离接上生产路径后，带空占位页（无 svg）的 deck 是常态而非异常。
 * 之前只是「我手动观察了一次没崩」，那不算保障——以后有人改 exporter
 * 或 deck-quality 就可能悄悄退化，所以在这里固化成断言。
 */
describe("P0-7 下游健壮性：含无 svg 页的 deck 可导出、可质检", () => {
  const mixedDeck: Deck = {
    id: "mixed",
    version: 2,
    title: "部分页失败",
    design: DEFAULT_DESIGN,
    slides: [
      { id: "s1", layout: "cover", title: "封面" }, // 失败页：无 svg
      {
        id: "s2",
        layout: "content",
        title: "内容页",
        bullets: [{ id: "b1", text: "要点", level: 0 }],
      },
      { id: "s3", layout: "closing", title: "结尾" },
    ],
    createdAt: 0,
    updatedAt: 0,
  };

  it("导出含无 svg 页的 deck 不抛错，且产物非空（render-ir 回退）", async () => {
    const { exportDeckToBlob } = await import("@/engine/pptx/exporter");
    const blob = await exportDeckToBlob(mixedDeck);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(1000);
  });

  it("质量检查对无 svg 页不崩，且不因缺 svg 刷出一堆无关错误", async () => {
    const { checkDeckQuality } =
      await import("@/services/quality/deck-quality");
    const findings = checkDeckQuality(mixedDeck);
    expect(Array.isArray(findings)).toBe(true);
    // 无 svg 页应被跳过（deck-quality 逐页检查前有 `if (!slide.svg) return`），
    // 因此不应产生任何 svg_* 规则报错
    const svgRules = findings.filter((f) => f.rule.startsWith("svg_"));
    expect(svgRules).toEqual([]);
  });

  it("全部页失败（空 deck 占位）时导出同样不崩", async () => {
    const allFailed: Deck = {
      ...mixedDeck,
      slides: [
        { id: "s1", layout: "cover", title: "封面" },
        { id: "s2", layout: "content", title: "内容" },
      ],
    };
    const { exportDeckToBlob } = await import("@/engine/pptx/exporter");
    const blob = await exportDeckToBlob(allFailed);
    expect(blob.size).toBeGreaterThan(1000);
  });
});
