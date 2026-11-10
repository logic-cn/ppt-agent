/**
 * 页面结构规划（pagePlan）的语义角色与规划项类型。
 * 这是 L1 Strategist 产出「设计契约 + 语义角色规划」的一部分，
 * 供 L2 Executor 逐页生成 SVG 时使用。
 */

import type { SlideLayout } from "./layouts";
import type { PlanChartType } from "./chart";

export type { PlanChartType } from "./chart";

/** 每页的语义角色：决定该页承载的核心信息类型与视觉结构 */
export type SemanticRole =
  | "cover" // 封面
  | "section" // 章节过渡
  | "content" // 普通正文
  | "metrics" // 核心数字海报
  | "quote" // 金句 / 核心论点
  | "timeline" // 时间线 / 阶段走势
  | "comparison" // 对比 / 并列
  | "process" // 流程 / 步骤
  | "closing"; // 结尾

export const SEMANTIC_ROLES: SemanticRole[] = [
  "cover",
  "section",
  "content",
  "metrics",
  "quote",
  "timeline",
  "comparison",
  "process",
  "closing",
];

/**
 * 语义角色 → SlideLayout 的显式映射。
 * 语义角色集合与 SlideLayout 集合不完全重合（comparison/process 没有同名布局），
 * 禁止在 pipeline 中直接类型断言，必须经此表映射，保证写回 slide 的 layout 一定是合法值。
 */
export const ROLE_TO_LAYOUT: Record<SemanticRole, SlideLayout> = {
  cover: "cover",
  section: "section",
  content: "content",
  metrics: "metrics",
  quote: "quote",
  timeline: "timeline",
  comparison: "two-column",
  process: "content",
  closing: "closing",
};

/**
 * 语义角色 → 布局的兜底映射（未知/非法 role 一律 content）。
 *
 * 必须用 Object.hasOwn 判自有属性：ROLE_TO_LAYOUT 是对象字面量，`??` 只挡
 * null/undefined，挡不住原型链继承来的键。实测 role="toString"/"constructor"
 * 时 `ROLE_TO_LAYOUT[role] ?? "content"` 会返回函数对象，进而被当成 layout
 * 写进 slide，污染持久化数据。
 */
export function semanticRoleToLayout(role: string): SlideLayout {
  return Object.hasOwn(ROLE_TO_LAYOUT, role)
    ? ROLE_TO_LAYOUT[role as SemanticRole]
    : "content";
}

/**
 * SlideLayout → 语义角色的反查表（`ROLE_TO_LAYOUT` 的逆向，用于「重画单页」
 * 之类需要从既有 layout 反推 pagePlan 角色的场景）。
 *
 * 类型标注成 `Record<SlideLayout, SemanticRole>` 是本表的**关键守卫**：
 * `SLIDE_LAYOUTS`（src/types/layouts.ts）新增布局时，这里缺少对应键会直接
 * 编译报错，强制补齐；历史实现是在 store 里手写一个 Set 做交集、未知值静默
 * 降级为 content，新增布局会**静默**改变重画行为（与 P0-2 同类风险）。
 *
 * 说明：多个角色可能映到同一 layout（comparison→two-column、process→content），
 * 反查只能取「语义最贴近」的一个；非语义化布局（chart/image/cols-*）归 content。
 */
export const LAYOUT_TO_ROLE: Record<SlideLayout, SemanticRole> = {
  cover: "cover",
  section: "section",
  content: "content",
  "two-column": "comparison",
  chart: "content",
  image: "content",
  closing: "closing",
  "cols-2": "content",
  "cols-3": "content",
  "cols-4": "content",
  "cols-5": "content",
  "cols-6": "content",
  metrics: "metrics",
  quote: "quote",
  timeline: "timeline",
};

/**
 * 布局 → 语义角色的兜底映射（未知/非法 layout 一律 content）。
 * 与 `semanticRoleToLayout` 同理，必须用 Object.hasOwn 挡原型链继承键。
 */
export function layoutToSemanticRole(layout: string): SemanticRole {
  return Object.hasOwn(LAYOUT_TO_ROLE, layout)
    ? LAYOUT_TO_ROLE[layout as SlideLayout]
    : "content";
}

/** 规划项可建议的图表类型由 types/chart.ts 单一管理，此处仅做类型再导出 */

/** 单页内容规划：不含像素坐标，只描述「这一页要讲什么、怎么讲」 */
export interface PagePlanItem {
  /** 语义角色，决定视觉结构 */
  role: SemanticRole;
  /** 页面主标题 */
  title: string;
  /** 该页要传达的核心意图 / 一句话说明 */
  intent: string;
  /** 要点列表（正文页/章节页用） */
  bullets?: string[];
  /** 建议图表类型（metrics / comparison / timeline 等可带） */
  chartType?: PlanChartType;
  /** 引用/金句正文（quote 角色用） */
  quote?: string;
  /** 金句出处（quote 角色用） */
  attribution?: string;
  /** 演讲者备注（80–120 字讲稿，写入 slide.notes → 导出到 PPTX 备注页） */
  notes?: string;
}
