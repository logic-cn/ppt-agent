import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PresentationMode } from "./presentation-mode";
import { resolveTheme } from "@/themes";
import type { Deck } from "@/types/deck";

// 放映键盘测试与页面渲染无关，隔离重度渲染组件以缩小测试依赖面
vi.mock("@/engine/preview/render-slide-viewer", () => ({
  RenderSlideViewer: () => <div data-testid="render-slide" />,
}));

function makeDeck(): Deck {
  return {
    id: "d1",
    title: "测试",
    version: 2,
    design: {
      mode: "briefing",
      visualStyle: "soft-rounded",
      palette: "business-blue",
      canvasFormat: "ppt-16-9",
    },
    slides: [
      { id: "s1", layout: "cover", title: "第一页", subtitle: "封面" },
      {
        id: "s2",
        layout: "content",
        title: "第二页",
        bullets: [{ id: "b1", text: "要点", level: 0 }],
        notes: "这是备注ABC",
      },
      { id: "s3", layout: "closing", title: "第三页", subtitle: "结束" },
    ],
    createdAt: 0,
    updatedAt: 0,
  } as Deck;
}

describe("PresentationMode 键盘操作", () => {
  it("ArrowRight 翻到下一页，N 显示备注，Escape 退出", () => {
    const onExit = vi.fn();
    render(
      <PresentationMode
        deck={makeDeck()}
        theme={resolveTheme("business-blue", "soft-rounded")}
        onExit={onExit}
      />,
    );

    expect(screen.getByText("1 / 3")).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText("2 / 3")).toBeTruthy();

    fireEvent.keyDown(window, { key: "n" });
    expect(screen.getByText("这是备注ABC")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onExit).toHaveBeenCalled();
  });

  it("放映期间独占方向键，底层监听不再同时翻页", () => {
    // 模拟编辑器底部预览的 window 冒泡监听：修复前它会先翻页并导致放映层
    // 监听在派发途中被重挂，方向键丢失
    const background = vi.fn();
    window.addEventListener("keydown", background);
    render(
      <PresentationMode
        deck={makeDeck()}
        theme={resolveTheme("business-blue", "soft-rounded")}
        onExit={vi.fn()}
      />,
    );

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText("2 / 3")).toBeTruthy();
    expect(background).not.toHaveBeenCalled();
    window.removeEventListener("keydown", background);
  });

  it("ArrowLeft 与 ArrowDown 均按方向翻页", () => {
    render(
      <PresentationMode
        deck={makeDeck()}
        theme={resolveTheme("business-blue", "soft-rounded")}
        initialIndex={1}
        onExit={vi.fn()}
      />,
    );

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByText("1 / 3")).toBeTruthy();

    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(screen.getByText("2 / 3")).toBeTruthy();
  });
});

describe("PresentationMode 模态语义与焦点管理", () => {
  it("容器暴露 dialog 语义与可访问名称", () => {
    render(
      <PresentationMode
        deck={makeDeck()}
        theme={resolveTheme("business-blue", "soft-rounded")}
        onExit={vi.fn()}
      />,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    // 可访问名称来自现有 i18n 键 editor.present（中文界面）
    expect(dialog.getAttribute("aria-label")).toBe("演示");
  });

  it("进入放映后焦点移入容器", () => {
    render(
      <PresentationMode
        deck={makeDeck()}
        theme={resolveTheme("business-blue", "soft-rounded")}
        onExit={vi.fn()}
      />,
    );

    expect(document.activeElement).toBe(screen.getByRole("dialog"));
  });

  it("卸载后焦点归还触发按钮", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "放映";
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const { unmount } = render(
      <PresentationMode
        deck={makeDeck()}
        theme={resolveTheme("business-blue", "soft-rounded")}
        onExit={vi.fn()}
      />,
    );
    expect(document.activeElement).toBe(screen.getByRole("dialog"));

    unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("Tab 在容器内循环：末元素 Tab 回到首元素", () => {
    render(
      <PresentationMode
        deck={makeDeck()}
        theme={resolveTheme("business-blue", "soft-rounded")}
        onExit={vi.fn()}
      />,
    );

    const dialog = screen.getByRole("dialog");
    // 容器内可聚焦元素（底部操作栏按钮与左右热区）
    // jsdom 无布局引擎（offsetParent 恒 null），这里只按禁用态筛选
    const focusables = Array.from(
      dialog.querySelectorAll<HTMLElement>("button:not([disabled])"),
    );
    expect(focusables.length).toBeGreaterThan(1);

    const last = focusables[focusables.length - 1];
    last.focus();
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(last, { key: "Tab" });
    // 焦点应回到容器内首元素，而不是跑到被遮挡的编辑器
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(focusables[0]);
  });
});
