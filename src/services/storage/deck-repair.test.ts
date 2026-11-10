import { describe, it, expect } from "vitest";
import { repairDeck } from "./deck-repair";
import type { Deck, Slide } from "@/types/deck";

describe("deck-repair palette 兜底", () => {
  it("custom-* 配色予以保留（交由 resolveTheme 解析/兜底）", () => {
    const deck = {
      design: {
        mode: "briefing",
        visualStyle: "soft-rounded",
        palette: "custom-ghost",
      },
    } as unknown as Deck;
    const fixed = repairDeck(deck);
    expect(fixed.deck.design.palette).toBe("custom-ghost");
  });

  it("非 custom 的无效 palette 回退默认", () => {
    const deck = {
      design: {
        mode: "briefing",
        visualStyle: "soft-rounded",
        palette: "ghost-blue",
      },
    } as unknown as Deck;
    const fixed = repairDeck(deck);
    expect(fixed.deck.design.palette).toBe("business-blue");
  });
});

describe("deck-repair 语义化布局数据保留（回归：白名单缺失导致数据丢失）", () => {
  it("metrics 布局保留 layout + metric 字段", () => {
    const slide = {
      id: "m1",
      layout: "metrics",
      title: "营收突破",
      metric: {
        value: "970",
        unit: "亿美元",
        label: "年度营收",
        kicker: "同比 +24%",
      },
    } as unknown as Slide;
    const fixed = repairDeck({
      id: "d1",
      version: 2,
      title: "t",
      design: {
        mode: "pyramid",
        visualStyle: "swiss-minimal",
        palette: "business-blue",
      },
      slides: [slide],
    } as unknown as Deck);
    const s = fixed.deck.slides[0];
    expect(s.layout).toBe("metrics");
    expect(s.metric).toEqual({
      value: "970",
      unit: "亿美元",
      label: "年度营收",
      kicker: "同比 +24%",
    });
  });

  it("quote 布局保留 layout + quote + attribution", () => {
    const slide = {
      id: "q1",
      layout: "quote",
      title: "核心论点",
      quote: "数据不是答案，模型才是",
      attribution: "某分析师",
    } as unknown;
    const fixed = repairDeck({
      id: "d1",
      version: 2,
      title: "t",
      design: {
        mode: "pyramid",
        visualStyle: "swiss-minimal",
        palette: "business-blue",
      },
      slides: [slide],
    } as unknown as Deck);
    const s = fixed.deck.slides[0];
    expect(s.layout).toBe("quote");
    expect(s.quote).toBe("数据不是答案，模型才是");
    expect(s.attribution).toBe("某分析师");
  });

  it("timeline 布局保留 layout（不回退 content）", () => {
    const slide = {
      id: "t1",
      layout: "timeline",
      title: "发展历程",
    } as unknown;
    const fixed = repairDeck({
      id: "d1",
      version: 2,
      title: "t",
      design: {
        mode: "pyramid",
        visualStyle: "swiss-minimal",
        palette: "business-blue",
      },
      slides: [slide],
    } as unknown as Deck);
    expect(fixed.deck.slides[0].layout).toBe("timeline");
  });
});

/**
 * 回归：X1「SVG 设计真相」必须在持久化边界上原样保留。
 *
 * 历史缺陷：`repairSlide` 用白名单从零重建 slide，回填了 11 个字段却独缺
 * `svg` / `svgStale`；`repairDeck` 重建 deck 时也漏掉 `transition` /
 * `entranceAnimation`。因为 schema 里它们都是 optional，Zod 不报错，
 * 于是每次重新打开项目都静默丢掉整份 SVG，导出退回 render-ir 旧链路，
 * 随后自动保存把残缺 deck 覆盖写回磁盘——不可逆。
 *
 * 这类「白名单重建漏字段」缺陷不会让 tsc 报错、也不会让既有测试变红，
 * 只能靠这个用例守住。
 */
describe("deck-repair 保留 X1 设计真相与放映设置（回归：白名单漏字段）", () => {
  const baseDesign = {
    mode: "pyramid",
    visualStyle: "swiss-minimal",
    palette: "business-blue",
  } as const;

  it("slide 的 svg 与 svgStale 原样保留", () => {
    const svg =
      '<svg viewBox="0 0 1280 720"><rect x="0" y="0" width="10" height="10"/></svg>';
    const fixed = repairDeck({
      id: "d1",
      version: 2,
      title: "t",
      design: baseDesign,
      slides: [
        { id: "s1", layout: "content", title: "页一", svg, svgStale: true },
        { id: "s2", layout: "cover", title: "页二", svg, svgStale: false },
        { id: "s3", layout: "content", title: "页三" },
      ],
    } as unknown as Deck);

    expect(fixed.deck.slides[0].svg).toBe(svg);
    expect(fixed.deck.slides[0].svgStale).toBe(true);
    // false 必须保留，不能被 `if (slide.svgStale)` 这类真值判断吃掉
    expect(fixed.deck.slides[1].svgStale).toBe(false);
    // 没有 svg 的页面不应凭空获得该字段
    expect(fixed.deck.slides[2].svg).toBeUndefined();
    expect(fixed.deck.slides[2].svgStale).toBeUndefined();
  });

  it("deck 的 transition 与 entranceAnimation 原样保留", () => {
    const fixed = repairDeck({
      id: "d1",
      version: 2,
      title: "t",
      design: baseDesign,
      transition: "fade",
      entranceAnimation: false,
      slides: [{ id: "s1", layout: "cover", title: "页一" }],
    } as unknown as Deck);

    expect(fixed.deck.transition).toBe("fade");
    // false 同上，不能被真值判断吞掉
    expect(fixed.deck.entranceAnimation).toBe(false);
  });

  it("非字符串 svg 与非布尔 svgStale 不被带进 schema", () => {
    const fixed = repairDeck({
      id: "d1",
      version: 2,
      title: "t",
      design: baseDesign,
      slides: [
        {
          id: "s1",
          layout: "content",
          title: "页一",
          svg: 123,
          svgStale: "yes",
        },
      ],
    } as unknown as Deck);

    expect(fixed.deck.slides[0].svg).toBeUndefined();
    expect(fixed.deck.slides[0].svgStale).toBeUndefined();
  });
});
