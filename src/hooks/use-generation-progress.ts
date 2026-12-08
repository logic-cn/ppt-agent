import { useEffect, useState } from "react";
import { useT } from "@/hooks/use-page-t";
import {
  elapsedSeconds,
  formatElapsed,
  useGenerationFollowStore,
} from "@/store/generation-follow";

/**
 * 生成进度文案：逐页 done/total + 已用时长。
 *
 * 端侧模型生成一份 10 页 deck 需要 10–15 分钟，只显示「思考中…」会让用户
 * 无法区分「还在跑」与「卡死」。耗时每秒重算；页数未知时（大纲阶段）
 * 退回带耗时的规划文案；未开始生成时退回通用思考文案。
 *
 * 抽成 hook 是因为有三个生成入口（AI 对话 / 模板 / 文档导入）都要显示它，
 * 各自实现一份会出现三套页码口径。
 */
export function useGenerationProgress(): string {
  const t = useT();
  const donePages = useGenerationFollowStore((s) => s.donePages);
  const totalPages = useGenerationFollowStore((s) => s.totalPages);
  const startedAt = useGenerationFollowStore((s) => s.startedAt);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!startedAt) return;
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  if (!startedAt) return t("chat.thinking");
  const elapsed = formatElapsed(elapsedSeconds(startedAt, Date.now()));
  if (!totalPages) return t("chat.generatingPlanning", { elapsed });
  return t("chat.generatingProgress", {
    done: donePages,
    total: totalPages,
    elapsed,
  });
}
