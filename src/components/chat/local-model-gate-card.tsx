import { useMemo, useState } from "react";
import { AlertCircle, Download, Loader2, Wifi } from "lucide-react";
import { useT } from "@/hooks/use-page-t";
import { useModelStore } from "@/store/model";
import { useSettingsStore } from "@/store/settings";
import { Button } from "@/components/ui/button";
import { MODEL_REGISTRY } from "@/services/model-manager";
import { isLocalProviderConfig } from "@/types/llm";

/**
 * 本地模型下载门控卡片（P-03）。
 *
 * 背景：本地模型是「零配置开箱即用」的核心卖点，但首次生成要下载 0.6–1.5GB。
 * 下载失败时原先只有一行错误文本，用户既不知道下一步能做什么，也没有降级路径——
 * 关键路径失败的恢复成本极高。
 *
 * 这张卡片把三条恢复路径放到位：
 *   1. 重试（失败后）
 *   2. 换极速档（体积约 1/2，低配机器更容易成功）
 *   3. 改用外部大模型（彻底绕开下载）
 *
 * 只在「当前 provider 是本地模型」且「未就绪」时显示；就绪后自动消失，不占空间。
 */
export function LocalModelGateCard() {
  const t = useT();
  const state = useModelStore((s) => s.state);
  const progress = useModelStore((s) => s.progress);
  const error = useModelStore((s) => s.error);
  const tier = useModelStore((s) => s.tier);
  const download = useModelStore((s) => s.download);
  const cancelDownload = useModelStore((s) => s.cancelDownload);
  const setTier = useModelStore((s) => s.setTier);
  const activeProvider = useSettingsStore((s) => s.settings.activeProvider);
  const providers = useSettingsStore((s) => s.settings.providers);
  const [switching, setSwitching] = useState(false);

  const isLocal = useMemo(() => {
    const cfg = providers[activeProvider];
    return cfg ? isLocalProviderConfig(cfg) : false;
  }, [providers, activeProvider]);

  // 就绪 / 非桌面端 / 非本地 provider：都不显示
  if (!isLocal) return null;
  if (state === "loaded" || state === "unsupported" || state === "unknown") {
    return null;
  }

  const sizeText = formatSize(MODEL_REGISTRY[tier].sizeBytes);
  const percent =
    progress && progress.total
      ? Math.min(99, Math.round((progress.downloaded / progress.total) * 100))
      : null;

  const onSwitchTier = async () => {
    setSwitching(true);
    try {
      // 换到另一档：切换本身会重置下载状态并重新探测，不自动开始下载
      await setTier(tier === "standard" ? "light" : "standard");
    } finally {
      setSwitching(false);
    }
  };

  const onUseExternal = () => {
    // 打开设置里的模型区：交给用户选外部 provider，比在这里塞一个内联表单更可靠
    window.dispatchEvent(new CustomEvent("ppt-agent:open-settings"));
  };

  const isDownloading = state === "downloading" || state === "loading";
  const isError = state === "error";

  return (
    <div
      role="status"
      data-model-gate=""
      className="mx-3 mb-2 rounded-lg border border-border bg-bg-elevated px-3 py-2.5"
    >
      <div className="flex items-start gap-2">
        {isError ? (
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-danger"
            aria-hidden="true"
          />
        ) : isDownloading ? (
          <Loader2
            className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-accent"
            aria-hidden="true"
          />
        ) : (
          <Download
            className="mt-0.5 h-4 w-4 shrink-0 text-accent"
            aria-hidden="true"
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-text-primary">
            {isError
              ? t("model.error", { message: error ?? "" })
              : isDownloading
                ? t("model.downloading", { percent: percent ?? 0 })
                : t("model.gateTitle")}
          </p>
          {!isError && !isDownloading && (
            <p className="mt-0.5 text-xs leading-5 text-text-muted">
              {t("model.gateDesc", { size: sizeText })}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {isDownloading ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void cancelDownload()}
              >
                {t("common.cancel")}
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void download()}
                disabled={switching}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                {isError ? t("common.retry") : t("model.download")}
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void onSwitchTier()}
              loading={switching}
              disabled={isDownloading}
            >
              {tier === "standard"
                ? t("model.switchToLight")
                : t("model.switchToStandard")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onUseExternal}
            >
              <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
              {t("model.gateSwitch")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function formatSize(bytes: number): string {
  const gb = bytes / 1024 / 1024 / 1024;
  return `${gb.toFixed(2)} GB`;
}
