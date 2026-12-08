import { useEffect, useRef, useState } from "react";
import { CornerDownRight, Indent, Outdent, Plus, Trash2 } from "lucide-react";
import type { BulletNode } from "@/types/deck";
import { useT } from "@/hooks/use-page-t";
import {
  MAX_BULLET_DEPTH,
  canIndent,
  flattenBullets,
  indentBullet,
  insertChild,
  insertSibling,
  makeBullet,
  outdentBullet,
  removeBullet,
  setBulletText,
} from "@/components/inspector/bullet-tree";

interface Props {
  bullets: BulletNode[];
  onChange: (bullets: BulletNode[]) => void;
}

const ICON_BTN =
  "rounded p-1 text-text-muted transition-colors hover:bg-bg-hover hover:text-text-primary disabled:opacity-25 disabled:hover:bg-transparent";

/**
 * 嵌套要点编辑器。
 *
 * 此前检查器只能只读展示 bullets，嵌套结构（BulletNode.children）没有任何
 * 增删改入口——README 却把「嵌套 bullet」列为特性。
 *
 * 重要语义：`bullets` 在 SVG_VISUAL_FIELDS 里，改动它会让 store 把该页标记为
 * svgStale。而 X1 架构下画面与导出的真相是 slide.svg，文字由逐页 LLM 生成，
 * 所以**改完要点必须重画该页才会反映到画面和导出**。这里的提示文案就是为此
 * 存在的，否则用户会以为编辑器坏了。
 */
export function BulletsEditor({ bullets, onChange }: Props) {
  const t = useT();
  const rows = flattenBullets(bullets);
  // 文本草稿按节点 id 存：结构变化会让 path 索引位移，id 才是稳定键
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const lastCommitted = useRef<Record<string, string>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // 外部改动（AI patch / 重画 / 撤销）才覆盖草稿；自身落盘的回显不打断输入
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const { node } of flattenBullets(bullets)) {
      if (lastCommitted.current[node.id] !== node.text) {
        next[node.id] = node.text;
        lastCommitted.current[node.id] = node.text;
      }
    }
    setDrafts((prev) => {
      const merged = { ...prev };
      for (const id of Object.keys(next)) delete merged[id];
      return merged;
    });
  }, [bullets]);

  // 卸载时清掉所有待提交定时器，避免卸载后回调触发 setState
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of Object.values(pending)) clearTimeout(timer);
    };
  }, []);

  const commitText = (id: string, path: number[], text: string) => {
    setDrafts((prev) => ({ ...prev, [id]: text }));
    if (timers.current[id]) clearTimeout(timers.current[id]);
    timers.current[id] = setTimeout(() => {
      lastCommitted.current[id] = text;
      onChange(setBulletText(bullets, path, text));
    }, 300);
  };

  /** 在该节点之后插入同级要点 */
  const addButton = (parentPath: number[]) => (
    <button
      type="button"
      onClick={() => onChange(insertSibling(bullets, parentPath, makeBullet()))}
      className={ICON_BTN}
      title={t("inspector.bulletAddSibling")}
      aria-label={t("inspector.bulletAddSibling")}
    >
      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );

  return (
    <div className="space-y-1.5">
      {rows.map(({ node, path, depth }) => {
        const value = drafts[node.id] ?? node.text;
        const hasChildren = (node.children?.length ?? 0) > 0;
        // 缩进会把整棵子树一起拖下去，所以带子节点的要点不能缩进——
        // 只看深度会让按钮「可点但什么也不做」（indentBullet 会静默拒绝）。
        const indentable = canIndent(depth) && path.length > 0 && !hasChildren;
        const canAddChild = depth < MAX_BULLET_DEPTH;
        return (
          <div
            key={node.id}
            className="flex items-center gap-1 rounded-lg bg-bg-surface px-2 py-1"
            style={{ marginLeft: depth * 14 }}
          >
            <span
              className="shrink-0 text-[10px] text-text-muted"
              aria-hidden="true"
            >
              {depth === 0 ? "●" : depth === 1 ? "○" : "▪"}
            </span>
            <input
              value={value}
              onChange={(e) => commitText(node.id, path, e.target.value)}
              placeholder={t("inspector.bulletPlaceholder")}
              aria-label={t("inspector.bulletText", { n: path.join("-") })}
              className="min-w-0 flex-1 bg-transparent text-xs text-text-secondary focus:outline-none"
            />
            {addButton(path)}
            <button
              type="button"
              onClick={() => onChange(insertChild(bullets, path, makeBullet()))}
              disabled={!canAddChild}
              className={ICON_BTN}
              title={t("inspector.bulletAddChild")}
              aria-label={t("inspector.bulletAddChild")}
            >
              <CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onChange(outdentBullet(bullets, path))}
              disabled={path.length < 2}
              className={ICON_BTN}
              title={t("inspector.bulletOutdent")}
              aria-label={t("inspector.bulletOutdent")}
            >
              <Outdent className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onChange(indentBullet(bullets, path))}
              disabled={
                !indentable ||
                !bullets[path[0]] ||
                (path.length === 1 && path[0] === 0)
              }
              className={ICON_BTN}
              title={t("inspector.bulletIndent")}
              aria-label={t("inspector.bulletIndent")}
            >
              <Indent className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onChange(removeBullet(bullets, path))}
              className={`${ICON_BTN} hover:text-danger`}
              title={t("inspector.bulletDelete")}
              aria-label={t("inspector.bulletDelete")}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}

      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => onChange(insertSibling(bullets, [], makeBullet()))}
          className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary"
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
          {t("inspector.bulletAdd")}
        </button>
      </div>

      <p className="text-[10px] leading-4 text-text-muted">
        {t("inspector.bulletsHint")}
      </p>
    </div>
  );
}
