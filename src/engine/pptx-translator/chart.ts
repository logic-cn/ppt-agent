import type PptxGenJS from "pptxgenjs";
import { DEFAULT_CHART_COLORS } from "../chart-colors";
import type { SpecLock } from "@/design/spec-lock";
import { SVG_CHART_TYPES, isSvgChartType } from "@/types/chart";
import { setCanvasScope } from "./elements";

/*
 * 图表标记约定（供 SVG 生成端 svg-gen prompt 同步）：
 * SVG 内原生图表用 <g> 包裹并携带以下 data 属性：
 *   - data-chart-type: 图表类型，直接对应 pptxgenjs 的 CHART_NAME；
 *       合法取值由 types/chart.ts 的 SVG_CHART_TYPES 单一管理（可持久化的
 *       bar/pie/line/doughnut + 仅 SVG 标记可用的 area/bar3D/radar；
 *       scatter/bubble 因需 [x,y] 数据与本约定的单 value 结构不兼容而不收录），
 *       非法值跳过。
 *   - data-chart-data: JSON 数组，每项形如 {"label":"A","value":10}，
 *       翻译为单一 series 的 labels / values。
 *   - 可选 x / y / width / height（SVG 像素）：定义图表在画布中的位置与尺寸；
 *       也可用 transform="translate(x,y)" 平移定位（二者缺省时回退默认区域
 *       x=100,y=100,w=1080,h=520，SVG 像素）。
 */

/**
 * 合法类型集合与质量检查器同源（types/chart.ts 的 SVG_CHART_TYPES）。
 * `satisfies` 保留字面量元组类型、同时确保每一项都是 PptxGenJS 认得的
 * CHART_NAME——新增类型若拼错或不被 pptxgenjs 支持，此处直接编译报错。
 * 导出供「检查器与翻译器接受集合完全相等」的一致性测试直接比对。
 */
export const VALID_CHART_TYPES =
  SVG_CHART_TYPES satisfies readonly PptxGenJS.CHART_NAME[];

// 默认调色板：无 specLock 注入时的展示色（单一事实源 engine/chart-colors）
const DEFAULT_PALETTE = [...DEFAULT_CHART_COLORS];

let SVG_W = 1280;
let SVG_H = 720;
let SLIDE_W = 13.3333;
let SLIDE_H = 7.5;

// 读取 SVG 像素属性，NaN/缺失时用 fallback（保留合法的 0 坐标）。
function numAttr(el: Element, name: string, fallback: number): number {
  const raw = el.getAttribute(name);
  if (raw == null) return fallback;
  const n = Number(raw);
  return Number.isNaN(n) ? fallback : n;
}

// 解析 transform="translate(x, y)" 的平移偏移（兼容 translate(x y) 与带单位写法）。
// 仅取第一组 translate，其余变换（rotate/scale）不影响图表定位，忽略。
function parseTranslate(el: Element): { dx: number; dy: number } {
  const t = el.getAttribute("transform") ?? "";
  const m = t.match(/translate\(\s*([-0-9.]+)[ ,]+([-0-9.]+)\s*\)/);
  if (!m) return { dx: 0, dy: 0 };
  return { dx: Number(m[1]) || 0, dy: Number(m[2]) || 0 };
}

interface ChartPoint {
  label: string;
  value: number;
}

export function translateChart(
  gEl: Element,
  pptxSlide: PptxGenJS.Slide,
  specLock?: SpecLock,
): void {
  // B5：与 elements 同步画布作用域
  if (specLock) {
    setCanvasScope(specLock.canvas.w, specLock.canvas.h);
  }
  const typeAttr = gEl.getAttribute("data-chart-type");
  const dataAttr = gEl.getAttribute("data-chart-data");
  if (!typeAttr || !dataAttr)
    return console.warn(
      "[chart] 缺少 data-chart-type / data-chart-data 属性，已跳过该图表",
    );

  // 与质量门用同一个守卫判定合法性：类型一旦不在 SVG_CHART_TYPES 内，导出端
  // 与检查器的结论必须一致（否则会出现「质量门放行、导出静默丢图」）。
  if (!isSvgChartType(typeAttr))
    return console.warn(`[chart] 非法图表类型: ${typeAttr}，已跳过该图表`);
  // SvgChartType 的每个成员都是 PptxGenJS.CHART_NAME 的成员（见文件头的
  // satisfies 约束），因此这里无须断言即可直接交给 addChart。
  const type = typeAttr;

  let points: ChartPoint[] = [];
  try {
    const parsed = JSON.parse(dataAttr);
    if (Array.isArray(parsed)) {
      points = parsed.map((d: { label?: unknown; value?: unknown }) => ({
        label: String(d.label ?? ""),
        value: Number(d.value ?? 0),
      }));
    }
  } catch {
    return console.warn("[chart] data-chart-data 非法 JSON，已跳过该图表");
  }
  if (points.length === 0)
    return console.warn("[chart] data-chart-data 为空数组，已跳过该图表");

  const { dx, dy } = parseTranslate(gEl);
  // 坐标优先取 x/y 属性，缺省（null）时回退 transform 平移偏移，再回退默认区域；
  // 显式 x="0"/y="0" 是合法坐标，不能用 ||（falsy 会被误换成默认值）
  const xAttr = numAttr(gEl, "x", Number.NaN);
  const yAttr = numAttr(gEl, "y", Number.NaN);
  const x = Number.isNaN(xAttr) ? (dx !== 0 ? dx : 100) : xAttr;
  const y = Number.isNaN(yAttr) ? (dy !== 0 ? dy : 100) : yAttr;
  const w = numAttr(gEl, "width", 1080);
  const h = numAttr(gEl, "height", 520);

  const chartData = [
    {
      name: "数据",
      labels: points.map((p) => p.label),
      values: points.map((p) => p.value),
    },
  ];

  // 优先使用 specLock 设计契约配色作为图表系列色，无 specLock 时回退默认调色板
  const palette =
    specLock && specLock.colors
      ? [
          specLock.colors.primary,
          specLock.colors.secondary,
          specLock.colors.accent,
          specLock.colors.text,
          specLock.colors.textMuted,
        ].filter(Boolean)
      : DEFAULT_PALETTE;
  const effectivePalette = palette.length > 0 ? palette : DEFAULT_PALETTE;
  // pptxgenjs 只对 pie/doughnut 逐点取色；bar/line 传逐点色会让整条系列
  // 只用第一个颜色之外的色值不可控（预览多色、导出单色的不一致来源之一）。
  // 逐点着色仅用于饼/环，其余类型整系列取首个主色。
  const chartColors =
    type === "pie" || type === "doughnut"
      ? points.map((_, i) => effectivePalette[i % effectivePalette.length])
      : [effectivePalette[0]];

  // 可选图表标题：SVG 生成端用 data-chart-title 标注
  const chartTitle = gEl.getAttribute("data-chart-title") ?? undefined;

  const chartOpts = {
    x: (x / SVG_W) * SLIDE_W,
    y: (y / SVG_H) * SLIDE_H,
    w: (w / SVG_W) * SLIDE_W,
    h: (h / SVG_H) * SLIDE_H,
    showLegend: true,
    showTitle: !!chartTitle,
    title: chartTitle,
    chartColors,
  };

  pptxSlide.addChart(type, chartData, chartOpts);
}
