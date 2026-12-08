import { z } from "zod/v4";
import { NARRATIVE_MODE_IDS, VISUAL_STYLE_IDS } from "@/types/design";
import { SLIDE_LAYOUTS } from "@/types/layouts";
import { PLAN_CHART_TYPES } from "@/types/chart";
import { IMAGE_SOURCES } from "@/types/deck";
import type { Deck, Slide, BulletNode } from "@/types/deck";

export const CURRENT_DECK_VERSION = 2;

const designSchema = z.object({
  mode: z.enum(NARRATIVE_MODE_IDS as [string, ...string[]]),
  visualStyle: z.enum(VISUAL_STYLE_IDS as [string, ...string[]]),
  palette: z.string(),
  canvasFormat: z.string().optional(),
  templateId: z.string().optional(),
  modeBehavior: z.string().optional(),
  visualStyleBehavior: z.string().optional(),
});

/**
 * 要点节点。必须递归：`BulletNode.children` 在任意深度都是 BulletNode[]。
 *
 * 曾因只把 children 声明到第二层（子项写成 {id,text,level} 而不带 children）
 * 而造成真实数据丢失：zod 默认剥离未声明的键，而 parseStoredDeck 返回的是
 * 剥离后的 result.data，于是超出两层的要点在重新加载时静默消失。
 * 而 DECK_SCHEMA_COVERS_MODEL 只比顶层键，typecheck 根本抓不到这类深层缺口，
 * 只能靠 storage.migration.test.ts 里的多层往返用例守住。
 *
 * 递归是防御性的：当前编辑器与生成链路都只产两层（见 bullet-tree.ts 的
 * MAX_BULLET_DEPTH 注释），但存储层不应该静默销毁递给它的数据——
 * 类型本身就是递归的，schema 没理由比类型窄。
 */
const bulletNodeSchema: z.ZodType<BulletNode> = z.lazy(() =>
  z.object({
    id: z.string(),
    text: z.string(),
    level: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    children: z.array(bulletNodeSchema).optional(),
  }),
);

const slideContentItemSchema = z.object({
  id: z.string(),
  title: z.string().optional(),
  bullets: z.array(z.string()).optional(),
  body: z.string().optional(),
});

const slideElementSchema = z.object({
  id: z.string(),
  type: z.enum(["text", "image", "chart", "shape"]),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  content: z.string().optional(),
});

const chartSpecSchema = z.object({
  type: z.enum(PLAN_CHART_TYPES),
  title: z.string().optional(),
  data: z.array(z.object({ label: z.string(), value: z.number() })),
});

const imageSpecSchema = z.object({
  type: z.enum(IMAGE_SOURCES),
  prompt: z.string().optional(),
  url: z.string().optional(),
  alt: z.string(),
  position: z.enum(["full", "right", "background"]).optional(),
  attribution: z.string().optional(),
});

const slideSourceRefSchema = z.object({
  sourceId: z.string(),
  sectionId: z.string().optional(),
  chunkId: z.string().optional(),
  quote: z.string().optional(),
});

const metricSpecSchema = z.object({
  value: z.string(),
  unit: z.string().optional(),
  label: z.string(),
  kicker: z.string().optional(),
});

export const slideSchema = z.object({
  id: z.string(),
  layout: z.enum(SLIDE_LAYOUTS),
  title: z.string(),
  subtitle: z.string().optional(),
  body: z.string().optional(),
  bullets: z.array(bulletNodeSchema).optional(),
  items: z.array(slideContentItemSchema).optional(),
  elements: z.array(slideElementSchema).optional(),
  chart: chartSpecSchema.optional(),
  image: imageSpecSchema.optional(),
  metric: metricSpecSchema.optional(),
  quote: z.string().optional(),
  attribution: z.string().optional(),
  notes: z.string().optional(),
  sourceRefs: z.array(slideSourceRefSchema).optional(),
  // X1 链路：设计真相 SVG，必须持久化
  svg: z.string().optional(),
  // SVG 过期标记：结构化内容被编辑后为 true，提示重画同步
  svgStale: z.boolean().optional(),
});

export const deckSchema = z.object({
  id: z.string(),
  version: z.number(),
  title: z.string(),
  design: designSchema,
  transition: z.string().optional(),
  entranceAnimation: z.boolean().optional(),
  slides: z.array(slideSchema),
  createdAt: z.number(),
  updatedAt: z.number(),
  source: z
    .object({
      type: z.enum(["topic", "doc", "url"]),
      ref: z.string(),
    })
    .optional(),
});

export type ValidDeck = z.infer<typeof deckSchema>;
export type ValidSlide = z.infer<typeof slideSchema>;

/**
 * 编译期守卫：schema 必须覆盖手写类型 `Deck` / `Slide` 的**每一个字段**。
 *
 * 为什么需要它：`storage.ts` 用 `as unknown as Deck` 把 Zod 结果转成手写类型，
 * 这条强转让两者之间没有任何编译期关联。历史上 `slide.svg` 加进 `types/deck.ts`
 * 后忘了同步 `slideSchema` 与 `deck-repair.ts`，结果每次重新打开项目都静默丢光
 * 全部 SVG，而 `tsc --noEmit` 依然干净、873 个测试依然全绿。
 *
 * 这两个断言把「加字段忘了改 schema」变成编译错误：
 *   - 给 `Deck`/`Slide` 加字段但没加进 schema  → `Exclude<...>` 不为 never → 报错
 *   - 报错信息里会直接列出漏掉的字段名
 *
 * 注意方向：只要求 schema 覆盖手写类型（= 不漏字段），不要求反向相等，
 * 因为 schema 允许出现手写类型还没消费的字段（例如未来的迁移中间态）。
 */
type AssertSchemaCovers<
  Model,
  Schema,
  Missing = Exclude<keyof Model, keyof Schema>,
> = [Missing] extends [never] ? true : { __missingInSchema: Missing };

/** 若此处报错，说明 `Deck` 里有字段没写进 `deckSchema` */
export const DECK_SCHEMA_COVERS_MODEL: AssertSchemaCovers<Deck, ValidDeck> =
  true;

/** 若此处报错，说明 `Slide` 里有字段没写进 `slideSchema` */
export const SLIDE_SCHEMA_COVERS_MODEL: AssertSchemaCovers<Slide, ValidSlide> =
  true;

export interface DeckParseResult {
  success: boolean;
  data?: ValidDeck;
  error?: string;
  warnings?: string[];
  migrated?: boolean;
  futureVersion?: boolean;
  /** futureVersion 时文件里的版本号 */
  futureVersionNumber?: number;
}
