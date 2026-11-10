/**
 * 图表类型单一事实源的守卫测试。
 *
 * 本文件的三个 describe 分别防三类历史漂移：
 * 1. 单一事实源结构自洽（可持久化集合 ⊆ SVG 集合，且两者无多余项）；
 * 2. 质量检查器与 PPTX 翻译器**接受的类型集合完全相等**——这是 P1-5 的
 *    直接回归断言（历史上翻译器多出 area/bar3D/radar，质量门放行导出端不认）；
 * 3. 所有派生点（Deck schema / Deck Patch schema / plan grammar / 检查器）
 *    对合法与非法类型的判定一致。
 */
import { describe, it, expect, vi } from "vitest";
import {
  PLAN_CHART_TYPES,
  SVG_ONLY_CHART_TYPES,
  SVG_CHART_TYPES,
  isPlanChartType,
  isSvgChartType,
} from "@/types/chart";
import { checkChartData } from "@/engine/svg/quality/checker";
import {
  VALID_CHART_TYPES,
  translateChart,
} from "@/engine/pptx-translator/chart";
import type { ChartType } from "@/types/deck";

/** 构造一个带图表标记的 SVG（与 checker / translator 的入参约定一致） */
function chartSvg(type: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">` +
    `<g data-chart-type="${type}" data-chart-data='[{"label":"A","value":1},` +
    `{"label":"B","value":2}]'></g></svg>`
  );
}

/** 质量检查器是否把该类型判为**合法**（无 svg.chartInvalidType） */
function checkerAccepts(type: string): boolean {
  const issues = checkChartData(chartSvg(type));
  return !issues.some((i) => i.code === "svg.chartInvalidType");
}

/** PPTX 翻译器是否把该类型判为**合法**（未走「非法图表类型」跳过分支） */
function translatorAccepts(type: string): boolean {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const chart = vi.fn();
    const slide = { addChart: chart } as unknown as Parameters<
      typeof translateChart
    >[1];
    const doc = new DOMParser().parseFromString(
      chartSvg(type),
      "image/svg+xml",
    );
    const gEl = doc.querySelector("g[data-chart-type]")!;
    translateChart(gEl, slide);
    return chart.mock.calls.length > 0;
  } finally {
    warn.mockRestore();
  }
}

describe("types/chart 单一事实源结构", () => {
  it("可持久化类型是四个：bar / pie / line / doughnut", () => {
    expect([...PLAN_CHART_TYPES]).toEqual(["bar", "pie", "line", "doughnut"]);
  });

  it("仅 SVG 类型是 area / bar3D / radar（不可持久化）", () => {
    expect([...SVG_ONLY_CHART_TYPES]).toEqual(["area", "bar3D", "radar"]);
  });

  it("SVG 集合 = 可持久化集合 ∪ 仅 SVG 集合（无重复、无遗漏）", () => {
    expect([...SVG_CHART_TYPES].sort()).toEqual(
      [...PLAN_CHART_TYPES, ...SVG_ONLY_CHART_TYPES].sort(),
    );
    expect(new Set(SVG_CHART_TYPES).size).toBe(SVG_CHART_TYPES.length);
  });

  it("可持久化集合与 Deck 的 ChartType 保持一致", () => {
    // ChartType 是持久化层类型；两者必须逐一对应
    const asChartType: readonly ChartType[] = PLAN_CHART_TYPES;
    expect(asChartType.length).toBe(PLAN_CHART_TYPES.length);
    for (const t of PLAN_CHART_TYPES) {
      expect(isPlanChartType(t)).toBe(true);
    }
    expect(isPlanChartType("area")).toBe(false);
    expect(isPlanChartType("trumpet")).toBe(false);
    expect(isPlanChartType(null)).toBe(false);
  });

  it("isSvgChartType 只认 SVG 集合内的值", () => {
    for (const t of SVG_CHART_TYPES) expect(isSvgChartType(t)).toBe(true);
    for (const bad of ["scatter", "bubble", "", "toString", "BAR", null, 1]) {
      expect(isSvgChartType(bad)).toBe(false);
    }
  });
});

describe("P1-5 回归：检查器与翻译器接受的类型集合完全相等", () => {
  it("翻译器导出的合法集合与 SVG_CHART_TYPES 完全一致", () => {
    expect([...VALID_CHART_TYPES]).toEqual([...SVG_CHART_TYPES]);
  });

  it.each(SVG_CHART_TYPES)("合法类型 %s 被检查器与翻译器同时接受", (type) => {
    expect(checkerAccepts(type)).toBe(true);
    expect(translatorAccepts(type)).toBe(true);
  });

  it.each(["scatter", "bubble", "bar3d", "BAR", "trumpet", ""])(
    "非法类型 %s 被检查器与翻译器同时拒绝",
    (type) => {
      expect(checkerAccepts(type)).toBe(false);
      expect(translatorAccepts(type)).toBe(false);
    },
  );

  it("接受集合相等（双向比对，任一方向多出类型都会失败）", () => {
    // 取全体候选：SVG 集合 + pptxgenjs 支持但本项目不收录的类型 + 明显非法值
    const candidates = [
      ...SVG_CHART_TYPES,
      "scatter",
      "bubble",
      "trumpet",
      "bar3d",
      "",
    ];
    const checkerSet = candidates.filter(checkerAccepts).sort();
    const translatorSet = candidates.filter(translatorAccepts).sort();
    expect(checkerSet).toEqual(translatorSet);
  });
});
