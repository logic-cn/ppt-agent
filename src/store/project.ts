import { create } from "zustand";
import type { DeckMeta } from "@/types";
import { listDecks } from "@/services/storage";

interface ProjectStore {
  recent: DeckMeta[];
  loading: boolean;
  /**
   * 最近一次列表加载的错误原因；null 表示没有错误。
   * 必须与「列表为空」区分开：存储不可读时若只留空数组，
   * 界面会把故障渲染成「还没有项目」，用户会以为数据丢了。
   */
  loadError: string | null;
  loadRecent: () => Promise<void>;
}

export const useProjectStore = create<ProjectStore>((set) => ({
  recent: [],
  loading: false,
  loadError: null,

  loadRecent: async () => {
    set({ loading: true, loadError: null });
    try {
      const recent = await listDecks();
      set({ recent, loading: false, loadError: null });
    } catch (err) {
      // 错误原因留给界面展示（重试按钮就在错误提示旁边），
      // 同时清空列表，避免旧数据与错误态混淆
      const message = err instanceof Error ? err.message : String(err);
      set({ recent: [], loading: false, loadError: message });
      throw err;
    }
  },
}));
