/**
 * 生成跟随（E3）：主题生成期间，ChatPanel 上报正在生成的页索引，
 * 编辑器预览自动跟随切页（对应 PPT Master live preview 的 --live 行为）。
 *
 * 同时承载「长任务进度可见性」：逐页生成的 done/total 与起始时刻。
 * 生成一份 10 页 deck 在端侧模型上要 10–15 分钟，此前 UI 只显示一个
 * 转圈图标，用户无从判断「还在跑」还是「卡死了」，也不知道还要等多久。
 *
 * 注意：`generatingIndex`（预览跟随，由 onPageReady 驱动，语义是「刚生成完的页」）
 * 与 `donePages`（进度计数，由 onProgress 驱动）刻意分成两个字段。
 * 二者相差一页且更新时机不同，合并成一个会让预览在逐页生成时跳到空白页。
 */

import { create } from "zustand";

interface GenerationFollowState {
  /** 正在生成的页索引；null 表示不在生成中 */
  generatingIndex: number | null;
  setGeneratingIndex: (index: number | null) => void;
  /** 本地模型当前页实时输出（累积文本，仅生成期间展示） */
  partialText: string;
  setPartialText: (text: string) => void;
  /** 已完成页数 */
  donePages: number;
  /** 总页数；null 表示页数未知（如大纲阶段） */
  totalPages: number | null;
  /** 本次生成的起始时刻（ms）；null 表示不在生成中 */
  startedAt: number | null;
  /** 生成开始：重置页数与计时（totalPages 可留空，规划完成后再补） */
  startGeneration: (totalPages?: number | null) => void;
  /** 逐页进度上报：done 为已完成页数 */
  reportProgress: (done: number, total: number) => void;
  /** 生成结束：清空全部生成期状态 */
  endGeneration: () => void;
}

export const useGenerationFollowStore = create<GenerationFollowState>(
  (set) => ({
    generatingIndex: null,
    setGeneratingIndex: (index) => set({ generatingIndex: index }),
    partialText: "",
    setPartialText: (text) => set({ partialText: text }),
    donePages: 0,
    totalPages: null,
    startedAt: null,
    startGeneration: (totalPages) =>
      set({
        generatingIndex: null,
        partialText: "",
        donePages: 0,
        totalPages: totalPages ?? null,
        startedAt: Date.now(),
      }),
    reportProgress: (done, total) =>
      set({ donePages: Math.max(0, done), totalPages: total }),
    endGeneration: () =>
      set({
        generatingIndex: null,
        partialText: "",
        donePages: 0,
        totalPages: null,
        startedAt: null,
      }),
  }),
);

/** 已用时长（秒）；未开始返回 0 */
export function elapsedSeconds(startedAt: number | null, now: number): number {
  if (!startedAt) return 0;
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}

/** 秒 → mm:ss（超过 1 小时退化为 h:mm:ss） */
export function formatElapsed(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const sec = String(s % 60).padStart(2, "0");
  const min = Math.floor(s / 60);
  if (min >= 60) {
    const hr = Math.floor(min / 60);
    return `${hr}:${String(min % 60).padStart(2, "0")}:${sec}`;
  }
  return `${min}:${sec}`;
}
