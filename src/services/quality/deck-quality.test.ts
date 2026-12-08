import { describe, it, expect } from "vitest";
import {
  checkDeckQuality,
  hasHardError,
} from "@/services/quality/deck-quality";
import type { Deck } from "@/types/deck";

function createMockDeck(overrides?: Partial<Deck>): Deck {
  return {
    id: "test-deck",
    version: 1,
    title: "测试 Deck",
    design: {
      mode: "briefing",
      visualStyle: "soft-rounded",
      palette: "business-blue",
    },
    slides: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe("checkDeckQuality 分级", () => {
  it("缺封面 → hard", () => {
    const deck = createMockDeck({
      slides: [{ id: "s1", layout: "content", title: "第一页" }],
    });
    const findings = checkDeckQuality(deck);
    const cover = findings.find((f) => f.rule === "require_cover");
    expect(cover).toBeDefined();
    expect(cover!.severity).toBe("hard");
    expect(cover!.autoFixable).toBe(false);
    expect(hasHardError(findings)).toBe(true);
  });

  it("手动 deck 放宽结构校验：首尾缺失降级为 soft 且不阻断", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "content", title: "第一页" },
        { id: "s2", layout: "content", title: "最后一页" },
      ],
    });
    const findings = checkDeckQuality(deck, { relaxedStructure: true });
    const cover = findings.find((f) => f.rule === "require_cover");
    const closing = findings.find((f) => f.rule === "require_closing");
    expect(cover!.severity).toBe("soft");
    expect(closing!.severity).toBe("soft");
    // 提示文案与 code 保持可定位
    expect(cover!.code).toBe("deck.missingCover");
    expect(closing!.code).toBe("deck.missingClosing");
    expect(hasHardError(findings)).toBe(false);
  });

  it("内容页 8 条要点 → soft 且 autoFixable", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "封面" },
        {
          id: "s2",
          layout: "content",
          title: "要点过多",
          bullets: Array.from({ length: 8 }, (_, i) => ({
            id: `b${i}`,
            text: `要点 ${i + 1}`,
            level: 0 as const,
          })),
        },
        { id: "s3", layout: "closing", title: "总结" },
      ],
    });
    const findings = checkDeckQuality(deck);
    const bullets = findings.find((f) => f.rule === "bullets_too_many");
    expect(bullets).toBeDefined();
    expect(bullets!.severity).toBe("soft");
    expect(bullets!.autoFixable).toBe(true);
  });

  it("chart 布局但无图表数据 → hard", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "封面" },
        { id: "s2", layout: "chart", title: "数据图表" },
        { id: "s3", layout: "closing", title: "总结" },
      ],
    });
    const findings = checkDeckQuality(deck);
    const empty = findings.find((f) => f.rule === "empty_chart");
    expect(empty).toBeDefined();
    expect(empty!.severity).toBe("hard");
  });

  it("标题为「概述」→ soft（空泛标题）", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "封面" },
        { id: "s2", layout: "content", title: "概述" },
        { id: "s3", layout: "closing", title: "总结" },
      ],
    });
    const findings = checkDeckQuality(deck);
    const vague = findings.find((f) => f.rule === "vague_title");
    expect(vague).toBeDefined();
    expect(vague!.severity).toBe("soft");
  });
});

// ---- 图表事实校准（B4）----

const CHART_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
  <g data-chart-type="bar" data-chart-data='[{"label":"Q1","value":970},{"label":"Q2","value":1180}]'>
  </g>
</svg>`;

describe("checkChartFacts 图表事实校准", () => {
  it("图表数值在来源中找得到时不告警", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "content", title: "季度收入", svg: CHART_SVG },
      ],
    });
    const findings = checkDeckQuality(deck, {
      sourceText: "Q1 收入 970 万元，Q2 达到 1,180 万元",
    });
    expect(
      findings.filter((f) => f.rule === "chart_data_unverified"),
    ).toHaveLength(0);
  });

  it("图表数值在来源中找不到时报 soft 项", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "content", title: "季度收入", svg: CHART_SVG },
      ],
    });
    const findings = checkDeckQuality(deck, {
      sourceText: "本季度收入平稳增长，无具体数字。",
    });
    const unverified = findings.filter(
      (f) => f.rule === "chart_data_unverified",
    );
    expect(unverified).toHaveLength(1);
    expect(unverified[0].severity).toBe("soft");
    expect(unverified[0].slideId).toBe("s1");
    expect(unverified[0].message).toContain("970");
  });

  it("未提供 sourceText 时跳过校验", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "content", title: "季度收入", svg: CHART_SVG },
      ],
    });
    const findings = checkDeckQuality(deck);
    expect(
      findings.filter((f) => f.rule === "chart_data_unverified"),
    ).toHaveLength(0);
  });

  it("无 svg 的页面跳过校验", () => {
    const deck = createMockDeck({
      slides: [{ id: "s1", layout: "content", title: "纯文本页" }],
    });
    const findings = checkDeckQuality(deck, { sourceText: "没有任何数字" });
    expect(
      findings.filter((f) => f.rule === "chart_data_unverified"),
    ).toHaveLength(0);
  });
});

describe("SVG 层校验纳入质量检查（导出锁）", () => {
  const BAD_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect x="0" y="0" width="1280" height="720" fill="#F1F5F9"/><text x="100" y="200" font-size="20" fill="#D1D5DB">浅灰说明</text></svg>`;

  it("含阻断级 SVG 问题的 deck → svg_* hard finding，触发导出锁", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "封面", svg: BAD_SVG },
        { id: "s2", layout: "closing", title: "谢谢" },
      ],
    });
    const findings = checkDeckQuality(deck);
    const bad = findings.find(
      (f) => f.rule === "svg_aesthetics" && f.severity === "hard",
    );
    expect(bad).toBeDefined();
    expect(bad!.message).toContain("对比度不足");
    expect(bad!.slideId).toBe("s1");
    expect(hasHardError(findings)).toBe(true);
  });

  it("brand 级对比度塌陷跨页去重：同一 token 组合只报一条", () => {
    // business-blue：textMuted #94A3B8 压在 text #F1F5F9 上（两端都是 token）
    const brandSvg = (t: string) =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect x="0" y="0" width="1280" height="720" fill="#0C1929"/><rect x="50" y="50" width="400" height="120" fill="#F1F5F9"/><text x="100" y="120" font-size="20" fill="#94A3B8">${t}</text></svg>`;
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "封面", svg: brandSvg("页一") },
        { id: "s2", layout: "content", title: "正文", svg: brandSvg("页二") },
        { id: "s3", layout: "closing", title: "谢谢", svg: brandSvg("页三") },
      ],
    });
    const brand = checkDeckQuality(deck).filter((f) => f.rule === "svg_brand");
    expect(brand).toHaveLength(1);
    expect(brand[0].severity).toBe("hard");
  });

  it("skipSvgChecks 跳过 SVG 层校验（首屏门/纯大纲态）", () => {
    const deck = createMockDeck({
      slides: [{ id: "s1", layout: "cover", title: "封面", svg: BAD_SVG }],
    });
    const findings = checkDeckQuality(deck, { skipSvgChecks: true });
    expect(findings.filter((f) => f.rule.startsWith("svg_"))).toHaveLength(0);
  });

  it("无 svg 的纯大纲 deck 不产生 svg_* finding", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "封面" },
        { id: "s2", layout: "closing", title: "谢谢" },
      ],
    });
    expect(
      checkDeckQuality(deck).filter((f) => f.rule.startsWith("svg_")),
    ).toHaveLength(0);
  });

  it("warn 级美学问题映射为 soft finding（提示不阻断）", () => {
    const warnSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect x="0" y="0" width="1280" height="720" fill="#0C1929"/><text x="100" y="120" font-size="40" fill="#F1F5F9">标题</text><text x="100" y="200" font-size="24" fill="#F1F5F9">要点一</text><rect x="200" y="300" width="200" height="80" fill="#1A2D42" flood-opacity="0.6"/></svg>`;
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "封面", svg: warnSvg },
        { id: "s2", layout: "closing", title: "谢谢" },
      ],
    });
    const findings = checkDeckQuality(deck);
    const soft = findings.filter(
      (f) => f.rule === "svg_aesthetics" && f.severity === "soft",
    );
    expect(soft.some((f) => /阴影浓度/.test(f.message))).toBe(true);
    expect(
      findings.filter(
        (f) => f.rule.startsWith("svg_") && f.severity === "hard",
      ),
    ).toHaveLength(0);
  });
});

describe("deck 级可信度提示（PM 视角）", () => {
  it("无来源材料且含图表 → chart_sample_data soft 提示", () => {
    const deck = createMockDeck({
      slides: [
        {
          id: "s1",
          layout: "content",
          title: "季度收入",
          svg: CHART_SVG,
          notes: "讲稿",
        },
      ],
    });
    const findings = checkDeckQuality(deck);
    const finding = findings.find((f) => f.rule === "chart_sample_data");
    expect(finding).toBeDefined();
    expect(finding!.severity).toBe("soft");
    expect(finding!.params?.count).toBe(1);
  });

  it("提供 sourceText 时走事实校准，不重复提示", () => {
    const deck = createMockDeck({
      slides: [
        {
          id: "s1",
          layout: "content",
          title: "季度收入",
          svg: CHART_SVG,
          notes: "讲稿",
        },
      ],
    });
    const findings = checkDeckQuality(deck, {
      sourceText: "Q1 收入 970，Q2 收入 1180",
    });
    expect(
      findings.find((f) => f.rule === "chart_sample_data"),
    ).toBeUndefined();
  });

  it("无图表页不提示", () => {
    const deck = createMockDeck({
      slides: [{ id: "s1", layout: "content", title: "纯文本", notes: "讲稿" }],
    });
    expect(
      checkDeckQuality(deck).find((f) => f.rule === "chart_sample_data"),
    ).toBeUndefined();
  });

  it("缺备注页数 >0 → notes_missing soft 提示", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "content", title: "一", notes: "有讲稿" },
        { id: "s2", layout: "content", title: "二" },
        { id: "s3", layout: "content", title: "三", notes: "  " },
      ],
    });
    const finding = checkDeckQuality(deck).find(
      (f) => f.rule === "notes_missing",
    );
    expect(finding).toBeDefined();
    expect(finding!.severity).toBe("soft");
    expect(finding!.params?.count).toBe(2);
  });

  it("全部页面都有备注时不提示", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "content", title: "一", notes: "有讲稿" },
        { id: "s2", layout: "content", title: "二", notes: "也有" },
      ],
    });
    expect(
      checkDeckQuality(deck).find((f) => f.rule === "notes_missing"),
    ).toBeUndefined();
  });
});

/**
 * 空标题规则（roadmap §7.6 / 产品报告 P-07）。
 *
 * 语义要点：
 * - soft + 不可自动修复：空标题可能是刻意的纯视觉页（大图/大字海报），
 *   不该硬阻断导出，但必须提示，避免带病导出。
 * - 文案用页码而非标题：标题为空时套「页面「」…」句式会产生畸形文案。
 */
describe("checkDeckQuality 空标题规则", () => {
  it("标题为空字符串 → soft + code + 正确页码", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "封面" },
        { id: "s2", layout: "content", title: "" },
      ],
    });
    const findings = checkDeckQuality(deck).filter(
      (f) => f.rule === "empty_title",
    );
    expect(findings).toHaveLength(1);
    const finding = findings[0];
    expect(finding.severity).toBe("soft");
    expect(finding.autoFixable).toBe(false);
    expect(finding.code).toBe("deck.emptyTitle");
    expect(finding.params?.page).toBe(2);
    // 文案用页码，不得出现「页面「」」这种空标题畸形渲染
    expect(finding.message).toContain("第 2 页");
    expect(finding.message).not.toContain("「」");
  });

  it("纯空格标题同样算空（trim 判定）→ soft", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "   " },
        { id: "s2", layout: "content", title: "\t\n " },
      ],
    });
    const findings = checkDeckQuality(deck).filter(
      (f) => f.rule === "empty_title",
    );
    expect(findings).toHaveLength(2);
    expect(findings.map((f) => f.params?.page)).toEqual([1, 2]);
    expect(findings.every((f) => f.severity === "soft")).toBe(true);
  });

  it("非空标题不报空标题规则", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "年度复盘" },
        { id: "s2", layout: "content", title: "营收增长" },
      ],
    });
    expect(
      checkDeckQuality(deck).find((f) => f.rule === "empty_title"),
    ).toBeUndefined();
  });

  it("空标题不阻断导出（soft 不构成 hard error）", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "封面" },
        { id: "s2", layout: "content", title: "" },
        { id: "s3", layout: "closing", title: "谢谢" },
      ],
    });
    const findings = checkDeckQuality(deck);
    expect(findings.some((f) => f.rule === "empty_title")).toBe(true);
    expect(hasHardError(findings.filter((f) => f.rule === "empty_title"))).toBe(
      false,
    );
  });
});

/**
 * 回退渲染质量门。
 *
 * 无 svg 的历史页走 render-ir 回退渲染，而 validateRenderSlides 此前生产零调用。
 * 这里锁两件事：回退页的坏节点会被报出来，且有 svg 的页不会被误报。
 */
describe("checkFallbackRender", () => {
  // 只关心回退校验，用 skipSvgChecks 隔离掉 SVG 层噪音
  const svg = (t: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect x="0" y="0" width="1280" height="720" fill="#2563EB"/><text x="100" y="120" font-size="48" fill="#FFFFFF">${t}</text></svg>`;
  const opts = { skipSvgChecks: true };

  it("全部页都有 svg 时不产生回退告警", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "封面", svg: svg("一") },
        { id: "s2", layout: "closing", title: "谢谢", svg: svg("二") },
      ],
    });
    expect(
      checkDeckQuality(deck, opts).some((f) => f.rule === "fallback_render"),
    ).toBe(false);
  });

  it("无 svg 的页进入回退校验，且定为 soft 不阻断导出", () => {
    const deck = createMockDeck({
      slides: [
        { id: "s1", layout: "cover", title: "封面", svg: svg("一") },
        // 无 svg：回退到 render-ir 渲染
        {
          id: "s2",
          layout: "content",
          title: "正文",
          bullets: [{ id: "b1", text: "要点", level: 0 }],
        },
        { id: "s3", layout: "closing", title: "谢谢", svg: svg("三") },
      ],
    });
    const fallback = checkDeckQuality(deck, opts).filter(
      (f) => f.rule === "fallback_render",
    );
    // 回退渲染器对空要点页可能产出零节点（empty_nodes），也可能产出正常节点；
    // 这里锁的是「不会把老项目锁死在导出门外」，而不是具体条数
    expect(hasHardError(fallback)).toBe(false);
    for (const f of fallback) {
      expect(f.severity).toBe("soft");
      expect(f.autoFixable).toBe(false);
      expect(f.code).toBe("deck.fallbackRender");
      expect(f.params?.page).toBeTypeOf("number");
    }
  });
});
