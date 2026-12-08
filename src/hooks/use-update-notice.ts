import { useEffect } from "react";
import { checkForUpdate, isTauriRuntime } from "@/services/updater";
import { useToastStore } from "@/store/toast";
import { useT } from "@/hooks/use-page-t";

/**
 * 更新提示的节流窗口：24 小时内最多检查一次。
 *
 * 每次启动都打网络端点既拖慢启动、也对更新服务器无谓；而更新本身是按天粒度
 * 发布的（仓库里还有一条每日巡检 latest.json 的 workflow），一天一查足够。
 */
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const LAST_CHECK_KEY = "ppt-agent.update.lastCheckAt";
/** 延迟到首屏之后再查，避免和网络慢时的启动争资源 */
const STARTUP_DELAY_MS = 8000;

/**
 * 模块级标记：React StrictMode 下 effect 会跑两次，用 ref 挡不住（首次 cleanup
 * 会把定时器清掉，而 ref 已经是 true 导致不再重新排程）。
 */

function shouldCheckNow(): boolean {
  try {
    const raw = localStorage.getItem(LAST_CHECK_KEY);
    if (!raw) return true;
    const last = Number(raw);
    if (!Number.isFinite(last)) return true;
    return Date.now() - last >= CHECK_INTERVAL_MS;
  } catch {
    // localStorage 不可用（隐私模式等）时宁可多查一次
    return true;
  }
}

function markChecked(): void {
  try {
    localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
  } catch {
    // 写不进去不影响本次检查
  }
}

/**
 * 启动后静默检查更新，有新版则提示去设置页安装。
 *
 * 背景：更新能力早已接入（设置 → 关于与更新），但没有任何启动时检查——
 * 用户不会主动去设置页翻，于是「已发布新版本」这件事对绝大多数用户不可见。
 * 这里只做提示不做自动安装：安装会重启应用，不该在用户不知情时发生。
 */
export function useUpdateNotice(): void {
  const t = useT();
  const addToast = useToastStore((s) => s.add);

  useEffect(() => {
    // 非桌面端没有端侧更新通道，不排定时器
    if (!isTauriRuntime()) return;
    // 去重靠 shouldCheckNow 的节流窗口，不另设模块级标记：后者会让同一个模块
    // 实例里的第二次挂载永远早退（也不可测）。StrictMode 的 cleanup + 重新排程
    // 天然只会留下一个定时器。
    const timer = setTimeout(() => {
      void (async () => {
        if (!shouldCheckNow()) return;
        markChecked();
        const result = await checkForUpdate();
        if (result.status !== "available") return;
        addToast({
          type: "info",
          title: t("settings.updateFoundTitle", { version: result.version }),
          message: t("settings.updateFoundMessage"),
          // 更新提示比一般 toast 重要，留更久一点让人看见
          duration: 15000,
        });
      })();
    }, STARTUP_DELAY_MS);

    return () => clearTimeout(timer);
  }, [addToast, t]);
}
