import { memo, useMemo } from "react";
import { useT } from "@/hooks/use-page-t";
import { validateSvgSafety } from "@/engine/svg/spec-contract";

export type SvgViewerStatus = "loading" | "error" | "empty" | "ready";

interface SvgViewerProps {
  svg: string;
  className?: string;
  status?: SvgViewerStatus;
  errorMessage?: string;
  /** 画布宽高比（CSS aspect-ratio 值），随 deck.canvasFormat 传入；缺省 16:9 */
  aspect?: string;
}

function Placeholder({
  label,
  className,
  aspect,
  blocked,
}: {
  label: string;
  className?: string;
  aspect: string;
  /** 因安全校验失败而占位（用于测试定位与样式区分） */
  blocked?: boolean;
}) {
  return (
    <div
      data-svg-viewer=""
      data-svg-blocked={blocked ? "" : undefined}
      className={`relative flex w-full items-center justify-center overflow-hidden bg-bg-surface ${className ?? ""}`}
      style={{ aspectRatio: aspect }}
    >
      <span className="text-sm text-text-muted">{label}</span>
    </div>
  );
}

/**
 * SvgViewer 原生渲染 SVG 字符串（X1 链路的设计真相）。
 *
 * 安全说明：此处使用 dangerouslySetInnerHTML，是全仓唯一的 SVG 注入点。
 * 持久化修复后 svg 会从磁盘/导入项目 JSON 回到内存，不再只是「内部生成器
 * 产物」，因此渲染前必须在信任边界上重跑一次安全校验（`validateSvgSafety`：
 * 禁用元素 + 事件属性 + 危险协议 + 外部引用），失败则渲染错误占位、绝不注入。
 */
export const SvgViewer = memo(function SvgViewer({
  svg,
  className,
  status,
  errorMessage,
  aspect = "16 / 9",
}: SvgViewerProps) {
  const t = useT();
  const resolved = status ?? (svg ? ("ready" as const) : ("empty" as const));
  const safetyIssues = useMemo(
    () => (svg ? validateSvgSafety(svg) : []),
    [svg],
  );

  if (resolved === "loading") {
    return (
      <Placeholder
        label={t("common.generating")}
        className={className}
        aspect={aspect}
      />
    );
  }
  if (resolved === "error") {
    return (
      <Placeholder
        label={errorMessage ?? t("common.error")}
        className={className}
        aspect={aspect}
      />
    );
  }
  if (resolved === "empty") {
    return (
      <Placeholder
        label={t("common.empty")}
        className={className}
        aspect={aspect}
      />
    );
  }

  // 信任边界：校验不过的 svg 一律不注入 DOM
  if (safetyIssues.length > 0) {
    return (
      <Placeholder
        label={errorMessage ?? t("common.error")}
        className={className}
        aspect={aspect}
        blocked
      />
    );
  }

  return (
    <div
      data-svg-viewer=""
      className={`relative w-full overflow-hidden ${className ?? ""}`}
      // 幻灯片画布底色恒为白：SVG 本身自带画布底，容器仅兜底透明缝隙
      style={{ aspectRatio: aspect, background: "#fff" }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
});
