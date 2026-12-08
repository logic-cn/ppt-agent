import { useState, useRef, useEffect } from "react";
import { X, Sparkles, ArrowLeft } from "lucide-react";
import { PresetLibrary } from "./PresetLibrary";
import { buildDeckSvgs } from "@/engine/svg/pipeline";
import { buildTemplateGenerationContext } from "@/presets/template-context";
import { getPresetDisplay } from "@/presets/display";
import { withAppLanguage } from "@/services/generation/generation-options";
import { useSettingsStore } from "@/store/settings";
import { useToastStore } from "@/store/toast";
import type { DeckPreset } from "@/types/preset";
import type { Deck, Slide } from "@/types/deck";
import { useT } from "@/hooks/use-page-t";
import { useGenerationProgress } from "@/hooks/use-generation-progress";
import { useGenerationFollowStore } from "@/store/generation-follow";
import { useDialogFocus } from "@/hooks/use-dialog-focus";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";

interface Props {
  open: boolean;
  onClose: () => void;
  onGenerate: (params: {
    preset: DeckPreset;
    topic: string;
    slides: Slide[];
  }) => void | Promise<void>;
}

export function PresetPickerDialog({ open, onClose, onGenerate }: Props) {
  const t = useT();
  const lang = useSettingsStore((s) => s.settings.lang);
  const addToast = useToastStore((s) => s.add);
  const [preset, setPreset] = useState<DeckPreset | null>(null);
  const [topic, setTopic] = useState("");
  const [generating, setGenerating] = useState(false);
  // 模板生成同样走逐页 SVG 管线，耗时与 AI 对话入口同量级，共用一套进度口径
  const generationProgress = useGenerationProgress();
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  // 焦点进入弹窗并困在其中，关闭后归还触发元素
  useDialogFocus(open, dialogRef, dialogRef);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // 关闭后彻底复位，保证再次打开时回到模板列表而不是上次的主题输入页
  useEffect(() => {
    if (open) return;
    abortRef.current?.abort();
    abortRef.current = null;
    setPreset(null);
    setTopic("");
    setError(null);
    setGenerating(false);
  }, [open]);

  // 生成进行中关闭弹框（Esc/背景/X）：先终止生成，避免后台静默改写 deck
  const closeSafely = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    onClose();
  };

  // Esc 关闭（生成中同样先终止）
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSafely();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  const presetDisplay = preset ? getPresetDisplay(preset, lang) : null;

  const handlePick = (p: DeckPreset) => {
    setPreset(p);
    setTopic("");
    setError(null);
  };

  const handleGenerate = async () => {
    if (!preset || !topic.trim() || generating) return;
    setGenerating(true);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      // X1 管线：用 buildDeckSvgs 生成 svg 设计真相（构造临时 deck 供对齐页数）
      const tempDeck = {
        id: "x1-temp",
        title: topic.trim(),
        design: preset.design,
        slides: [],
        version: 2,
        createdAt: 0,
        updatedAt: 0,
      } as unknown as Deck;
      const templateCtx =
        buildTemplateGenerationContext(preset.id) ?? undefined;
      useGenerationFollowStore.getState().startGeneration();
      // P0-7：单页失败不中断整份模板生成。模板页数固定且较少，用一条
      // 汇总 Toast 提示（逐页弹会瞬间刷屏），失败页保留占位留待重画。
      const failedPages: number[] = [];
      const newDeck = await buildDeckSvgs(tempDeck, preset.design, {
        topic: topic.trim(),
        pageCount: Math.max(preset.slides.length, 1),
        templateCtx,
        // 模板声明的默认生成选项（场景/语气等）随 options 注入提示词
        options: withAppLanguage(templateCtx?.defaultOptions ?? {}, lang),
        signal: controller.signal,
        onProgress: (done, total) => {
          if (controller.signal.aborted) return;
          useGenerationFollowStore.getState().reportProgress(done, total);
        },
        isolatePageFailures: true,
        onPageError: (pageIndex) => {
          failedPages.push(pageIndex);
        },
      });
      if (failedPages.length > 0 && !controller.signal.aborted) {
        const pages = failedPages
          .slice()
          .sort((a, b) => a - b)
          .map((i) => i + 1)
          .join("、");
        addToast({
          type: "warning",
          title: t("gen.pagesFailedTitle"),
          message: t("gen.pagesFailed", {
            count: failedPages.length,
            pages,
          }),
        });
      }
      const slides = newDeck.slides;
      await onGenerate({ preset, topic: topic.trim(), slides });
      setPreset(null);
      onClose();
    } catch (e) {
      if (controller.signal.aborted) return;
      setError((e as Error).message || t("preset.generateError"));
    } finally {
      setGenerating(false);
      abortRef.current = null;
      useGenerationFollowStore.getState().endGeneration();
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preset-picker-title"
      onClick={closeSafely}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="mx-4 flex max-h-[80vh] w-full max-w-2xl flex-col rounded-2xl border border-border bg-bg-elevated shadow-xl outline-none animate-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 id="preset-picker-title" className="text-base font-semibold">
            {preset ? t("preset.enterTopic") : t("preset.library")}
          </h2>
          <IconButton
            label={t("common.close")}
            onClick={closeSafely}
            icon={<X className="h-4 w-4" />}
          />
        </div>
        <div className="overflow-y-auto p-5">
          {!preset ? (
            <PresetLibrary onPick={handlePick} />
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-text-primary">
                  {presetDisplay?.name}
                </span>
                <button
                  onClick={() => {
                    setPreset(null);
                    setError(null);
                  }}
                  className="flex items-center gap-1 text-[11px] text-text-muted hover:text-accent"
                >
                  <ArrowLeft className="h-3 w-3" />
                  {t("preset.back")}
                </button>
              </div>
              <p className="text-xs text-text-muted">
                {t("preset.enterTopicPrompt")}
              </p>
              <input
                type="text"
                value={topic}
                autoFocus
                onChange={(e) => setTopic(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !(e.nativeEvent as KeyboardEvent).isComposing
                  ) {
                    e.preventDefault();
                    void handleGenerate();
                  }
                }}
                placeholder={t("preset.topicPlaceholder")}
                className="w-full rounded-lg border border-border bg-bg-elevated px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/10"
              />
              {error && <p className="text-xs text-danger">{error}</p>}
              <Button
                variant="ai"
                size="md"
                className="w-full"
                loading={generating}
                onClick={handleGenerate}
                disabled={!topic.trim()}
              >
                {!generating && (
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                )}
                {generating ? generationProgress : t("preset.generateOutline")}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
