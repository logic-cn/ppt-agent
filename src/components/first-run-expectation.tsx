import { useMemo } from "react";
import { CheckCircle2, HardDriveDownload } from "lucide-react";
import { useT } from "@/hooks/use-page-t";
import { useModelStore } from "@/store/model";
import { useSettingsStore } from "@/store/settings";
import { MODEL_REGISTRY, isTauriRuntime } from "@/services/model-manager";
import { isLocalProviderConfig } from "@/types/llm";

/** 模型体积展示：与门控卡片同口径，避免两处出现不同的 GB 数字 */
export function formatModelSize(bytes: number): string {
  const gb = bytes / 1024 / 1024 / 1024;
  return `${gb.toFixed(2)} GB`;
}

/**
 * 首次使用预期管理。
 *
 * 背景：「零配置开箱即用」是这个产品的核心承诺，但它的兑现方式是把一个
 * 0.65–1.45 GB 的模型下载到本地，然后用 CPU 推理——一份 10 页的 deck 在
 * 端侧模型上要几分钟到十几分钟。如果首页只说「开箱即用」，用户点下生成后
 * 会在一段完全无预期的等待里流失。
 *
 * 所以这里按「当前 provider + 模型是否就绪」给出三种不同的实话：
 *   - 本地模型未下载：要下多少、下完能离线、大概要多久
 *   - 本地模型已就绪：直接能生成，不用联网
 *   - 外部模型 / 非桌面端：沿用原有的通用提示
 */
export function FirstRunExpectation() {
  const t = useT();
  const state = useModelStore((s) => s.state);
  const tier = useModelStore((s) => s.tier);
  const activeProvider = useSettingsStore((s) => s.settings.activeProvider);
  const providers = useSettingsStore((s) => s.settings.providers);

  const isLocal = useMemo(() => {
    const cfg = providers[activeProvider];
    return cfg ? isLocalProviderConfig(cfg) : false;
  }, [providers, activeProvider]);

  // 非桌面端没有端侧推理能力，谈下载体积没有意义
  if (!isTauriRuntime() || !isLocal) {
    return (
      <div className="mt-6 rounded-md bg-bg-surface px-4 py-3 text-sm text-text-muted">
        {t("home.apiKeyHint")}
      </div>
    );
  }

  const def = MODEL_REGISTRY[tier];
  const ready = state === "loaded" || state === "downloaded";

  return (
    <div className="mt-6 flex items-start gap-2 rounded-md bg-bg-surface px-4 py-3 text-sm text-text-muted">
      {ready ? (
        <CheckCircle2
          className="mt-0.5 h-4 w-4 shrink-0 text-success"
          aria-hidden="true"
        />
      ) : (
        <HardDriveDownload
          className="mt-0.5 h-4 w-4 shrink-0 text-accent"
          aria-hidden="true"
        />
      )}
      <span>
        {ready
          ? t("home.firstRunReady", { model: def.displayName })
          : t("home.firstRunDownload", {
              model: def.displayName,
              size: formatModelSize(def.sizeBytes),
            })}
      </span>
    </div>
  );
}
