import { useEffect, type RefObject } from "react";

/**
 * 元素是否参与键盘顺序。真实浏览器靠 `offsetParent` 判定可见性
 * （display:none 的祖先会让它变 null）。
 *
 * jsdom 没有布局引擎，`offsetParent` 对所有元素恒为 null；若只依赖它，
 * 焦点陷阱在测试里会因候选集为空而完全失效（真实浏览器不受影响）。
 * 因此在「文档无布局信息」时退化为属性判定，让同一份逻辑可测。
 */
function hasLayoutEngine(): boolean {
  const root = document.documentElement;
  return root.clientWidth > 0 || root.clientHeight > 0;
}

function isFocusableCandidate(el: HTMLElement, relyOnLayout: boolean): boolean {
  if (el.hasAttribute("disabled")) return false;
  if (el.hasAttribute("hidden")) return false;
  // 本项目用 Tailwind 的 .hidden 隐藏文件 input 等控件
  if (el.classList.contains("hidden")) return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  if (relyOnLayout) return el.offsetParent !== null;
  return el.style.display !== "none";
}

/**
 * 对话框焦点管理：打开时焦点移入（默认聚焦取消/中性按钮，危险按钮
 * 不自动聚焦——Enter 即破坏性操作是误删事故的常见来源）、Tab 循环
 * 困在对话框内、关闭时把焦点还给触发元素。
 *
 * @param open          对话框是否打开
 * @param containerRef  对话框容器（含 role="dialog" 的元素）
 * @param initialFocusRef 打开时聚焦的元素（推荐传「取消」按钮）
 */
export function useDialogFocus(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  initialFocusRef?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return;
    const container = containerRef.current;
    if (!container) return;

    // 记录触发元素，关闭时归还焦点
    const previouslyFocused = document.activeElement as HTMLElement | null;

    const relyOnLayout = hasLayoutEngine();

    // 焦点移入：优先指定元素，否则第一个可聚焦元素
    const focusables = () =>
      Array.from(
        container.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => isFocusableCandidate(el, relyOnLayout));

    (initialFocusRef?.current ?? focusables()[0])?.focus();

    // Tab 循环困在对话框内
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !container.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    container.addEventListener("keydown", onKeyDown);

    return () => {
      container.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [open, containerRef, initialFocusRef]);
}
