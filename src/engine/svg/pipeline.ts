import type { Deck, Slide, BulletNode } from "@/types/deck";
import type { DesignLock } from "@/types/design";
import type { GenerationOptions } from "@/types/generation";
import { buildSpecLock } from "@/design/spec-lock";
import { generatePagePlan } from "@/services/outline";
import { semanticRoleToLayout } from "@/types/page-plan";
import type { TemplateGenerationContext } from "@/presets/template-context";
import { generateDeckSvgs } from "./executor";
import type { SvgPage } from "./types";

/** 进度回调：已完成页数、总页数 */
export type DeckSvgProgress = (done: number, total: number) => void;

export interface BuildDeckSvgsOptions {
  /** 主题/听众/页数/文档内容等，透传给 generatePagePlan */
  topic: string;
  audience?: string;
  pageCount?: number;
  docContent?: string;
  signal?: AbortSignal;
  /** 生成前参数控制（场景/语气/密度/图表倾向/语言等），透传给 generatePagePlan */
  options?: GenerationOptions;
  /** 页面结构规划完成（D2 流式预览：上屏占位页） */
  onPlanReady?: (pages: import("@/types/page-plan").PagePlanItem[]) => void;
  /** 单页 SVG 就绪（含修复后覆盖）——D2 流式预览 */
  onPageReady?: (index: number, svg: string) => void;
  /** 模板生成上下文：约束 LLM 输出与模板页数/角色一致（P2 模板产品化） */
  templateCtx?: TemplateGenerationContext;
  onProgress?: DeckSvgProgress;
  /**
   * 单页失败是否隔离：为 true 时某页生成失败不会中断整份 deck，
   * 已有 slide 的 svg 会被保留（新页则以空 svg 占位），失败信息通过 onPageError 回传。
   *
   * 生产路径（chat-panel / PresetPickerDialog / importer）**一律传 true**——
   * 用户不该因为某一页超时/token 耗尽就丢掉整份 deck。
   * 实现上仍先跑完整三阶段管线（early gate + 版式轮换），仅在真失败时
   * 退化为逐页补齐，因此开启它不会牺牲生成质量。
   * 默认 false 仅为保持该函数的通用性（测试与脚本可显式关掉）。
   */
  isolatePageFailures?: boolean;
  /** isolatePageFailures 时逐页失败回调：pageIndex、错误信息、是否保留了旧 svg */
  onPageError?: (pageIndex: number, error: Error, keptOldSvg: boolean) => void;
}

export interface BuildDeckSvgsResult {
  deck: Deck;
  /** 失败的页面索引（isolatePageFailures 开启时才有） */
  failedPages: number[];
}

/** string[] -> BulletNode[] 的简单转换（仅在 pipeline 生成时使用） */
function bulletsToNodes(bullets: string[]): BulletNode[] {
  return bullets.map((text, i) => ({ id: `b${i}`, text, level: 0 }));
}
export async function buildDeckSvgs(
  deck: Deck,
  design: DesignLock,
  options: BuildDeckSvgsOptions,
): Promise<Deck> {
  const { deck: result } = await buildDeckSvgsDetailed(deck, design, options);
  return result;
}

export async function buildDeckSvgsDetailed(
  deck: Deck,
  design: DesignLock,
  options: BuildDeckSvgsOptions,
): Promise<BuildDeckSvgsResult> {
  const spec = buildSpecLock(design);
  const plan = await generatePagePlan({
    topic: options.topic ?? deck.title,
    design,
    audience: options.audience,
    pageCount: options.pageCount,
    docContent: options.docContent,
    signal: options.signal,
    templateCtx: options.templateCtx,
    options: options.options,
  });

  options.onPlanReady?.(plan);

  let pages: SvgPage[] = [];
  let failedPages: number[] = [];
  if (options.isolatePageFailures) {
    // 单页失败隔离（P0-7）：某页失败不中断整份 deck。
    //
    // 实现要点：先完整跑一遍三阶段管线（early gate 跨页一致性门 + 连续正文页
    // 版式轮换），正常的「全部成功」路径与不隔离时**行为完全一致**，不牺牲
    // 任何生成质量特性。只有当管线抛出非取消错误时，才退化为逐页补齐：
    //   - 已通过 onPageReady 收集到的页直接复用（不重复消耗 token）
    //   - 未完成的页逐页独立生成，失败页记录到 failedPages 并继续下一页
    // 这样既拿到了隔离的稳健性，又不会因为默认开启而让每次正常生成都丢掉
    // early gate 与版式轮换（pipeline 曾用「裸逐页循环」实现隔离，
    // 那样一旦接到生产路径就会让所有生成永久失去这两项质量能力）。
    const total = plan.length;
    const signal = options.signal;
    const collected = new Map<number, string>();
    const collect = (i: number, svg: string) => {
      collected.set(i, svg);
      options.onPageReady?.(i, svg);
    };

    try {
      await generateDeckSvgs(plan, spec, {
        onProgress: options.onProgress,
        signal,
        onPageReady: collect,
      });
    } catch (e) {
      // 用户取消必须整体中断，不能被当作「单页失败」吞掉
      if (e instanceof DOMException && e.name === "AbortError") throw e;
      // 管线在首个失败页中断：已收集到的页直接复用，未完成的页逐页补齐。
      // 注意这里不因「全部失败」而抛错——与既有行为保持一致（全部失败时
      // 返回一份全部为占位页的 deck，由调用方依据 failedPages/onPageError
      // 决定如何提示；静默吞掉才是问题，抛错会让 UI 只剩一条通用错误）。
      for (let i = 0; i < total; i++) {
        if (collected.has(i)) continue;
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        try {
          const { generateSlideSvg } = await import("./executor");
          const svg = await generateSlideSvg({
            specLock: spec,
            plan: plan[i],
            pageIndex: i,
            totalPages: total,
            signal,
          });
          collect(i, svg);
        } catch (pageErr) {
          if (
            pageErr instanceof DOMException &&
            pageErr.name === "AbortError"
          ) {
            throw pageErr;
          }
          failedPages.push(i);
          const err =
            pageErr instanceof Error ? pageErr : new Error(String(pageErr));
          const keptOldSvg = Boolean(deck.slides?.[i]?.svg);
          options.onPageError?.(i, err, keptOldSvg);
        }
        options.onProgress?.(i + 1, total);
      }
    }

    pages = [...collected.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([index, svg]) => ({ index, role: plan[index].role, svg }));
    failedPages.sort((a, b) => a - b);
  } else {
    pages = await generateDeckSvgs(plan, spec, {
      onProgress: options.onProgress,
      signal: options.signal,
      onPageReady: options.onPageReady,
    });
  }

  const baseSlides = deck.slides ?? [];
  const slides: Slide[] = baseSlides.map((s) => ({ ...s }));

  // 按页面索引对齐写回：非隔离模式 pages 与 plan 顺序一一对应；
  // 隔离模式下失败页不在 pages 中——已有 slide 保留旧 svg，新页以无 svg 占位（留待重画）。
  const pageByIndex = new Map(pages.map((p) => [p.index, p]));
  for (let i = 0; i < plan.length; i++) {
    const page = pageByIndex.get(i);
    if (i < slides.length) {
      // 写入新 svg 即代表以 SVG 为当前真相，清除过期标记
      // 同步 plan 的结构化内容（bullets/quote/attribution），防止 pipeline 生成后字段丢失
      // bullets：有旧值则保持，无旧值则从 plan 注入；quote/attribution 有旧值则保持，无旧值则从 plan 注入
      slides[i] = page
        ? {
            ...slides[i],
            svg: page.svg,
            svgStale: false,
            title: plan[i].title,
            bullets:
              slides[i].bullets !== undefined
                ? slides[i].bullets
                : bulletsToNodes(plan[i].bullets ?? []),
            quote: slides[i].quote ?? plan[i].quote,
            attribution: slides[i].attribution ?? plan[i].attribution,
            notes: slides[i].notes ?? plan[i].notes,
          }
        : slides[i];
    } else if (page) {
      slides.push({
        id: `s${i + 1}`,
        layout: semanticRoleToLayout(page.role),
        title: plan[i].title,
        svg: page.svg,
        bullets: bulletsToNodes(plan[i].bullets ?? []),
        quote: plan[i].quote,
        attribution: plan[i].attribution,
        notes: plan[i].notes,
      });
    } else {
      // 隔离模式下失败的新页：占位（无 svg），标题/布局从 plan 派生
      slides.push({
        id: `s${i + 1}`,
        layout: semanticRoleToLayout(plan[i].role),
        title: plan[i].title,
      });
    }
  }

  return {
    deck: {
      ...deck,
      design,
      slides,
      updatedAt: Date.now(),
    },
    failedPages,
  };
}
