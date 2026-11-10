/**
 * 图表类型单一事实源。
 *
 * 历史上「图表类型」在四个位置各写了一份字面量列表（plan / deck-patch schema /
 * 质量检查器 / PPTX 翻译器），其中翻译器那份多出 `area` / `bar3D` / `radar`，
 * 导致质量门放行检查器不认识的类型：同一份 SVG 在三方判定下结论不一致。
 *
 * 规则：
 * - 任何「会被持久化」的图表类型一律从 `PLAN_CHART_TYPES` 派生；
 * - 仅 SVG 标记（`data-chart-type`）可用、不进 Deck JSON 的类型放 `SVG_ONLY_CHART_TYPES`；
 * - 视图/校验/导出都不得再手写列表，新增类型只改本文件。
 */

/**
 * 可持久化的图表类型：写入 `Slide.chart.type` / Deck Patch 的 chart type，
 * 也即 pagePlan 可建议的 `chartType`。
 */
export const PLAN_CHART_TYPES = ["bar", "pie", "line", "doughnut"] as const;

export type PlanChartType = (typeof PLAN_CHART_TYPES)[number];

/**
 * 仅允许出现在 SVG 标记（`<g data-chart-type="...">`）上的类型：
 * pptx-translator 能把它们翻成原生图表，但无法写回 `Slide.chart`
 * （Deck schema 只接受 PLAN_CHART_TYPES），因此**不可持久化**。
 */
export const SVG_ONLY_CHART_TYPES = ["area", "bar3D", "radar"] as const;

/**
 * SVG 标记层接受的图表类型全集（= 可持久化 + 仅 SVG）。
 * 质量检查器与 PPTX 翻译器都必须以本集合判定合法性，不允许再各留一份。
 */
export const SVG_CHART_TYPES = [
  ...PLAN_CHART_TYPES,
  ...SVG_ONLY_CHART_TYPES,
] as const;

export type SvgChartType = (typeof SVG_CHART_TYPES)[number];

/** 可持久化图表类型守卫（用于 zod 之外的运行时窄化） */
export function isPlanChartType(v: unknown): v is PlanChartType {
  return (
    typeof v === "string" && (PLAN_CHART_TYPES as readonly string[]).includes(v)
  );
}

/** SVG 标记层合法图表类型守卫（质量门与翻译器共用同一判定） */
export function isSvgChartType(v: unknown): v is SvgChartType {
  return (
    typeof v === "string" && (SVG_CHART_TYPES as readonly string[]).includes(v)
  );
}
