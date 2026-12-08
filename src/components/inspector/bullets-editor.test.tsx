import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { BulletNode } from "@/types/deck";
import { useSettingsStore } from "@/store/settings";
import { BulletsEditor } from "./bullets-editor";

/**
 * 嵌套要点编辑器交互。
 *
 * 重点不是按钮存不存在，而是**每次操作回传的树是对的**——层级编辑一旦算错
 * 就会静默丢要点或把要点复制成两份，用户在画面上看不出来。
 */
describe("BulletsEditor", () => {
  const tree = (): BulletNode[] => [
    { id: "a", text: "A", level: 0 },
    {
      id: "b",
      text: "B",
      level: 0,
      children: [{ id: "b1", text: "B1", level: 1 }],
    },
  ];

  beforeEach(() => {
    useSettingsStore.getState().setLang("zh");
  });

  it("按深度渲染嵌套行", () => {
    render(<BulletsEditor bullets={tree()} onChange={vi.fn()} />);
    expect(screen.getByDisplayValue("A")).toBeTruthy();
    expect(screen.getByDisplayValue("B")).toBeTruthy();
    expect(screen.getByDisplayValue("B1")).toBeTruthy();
  });

  it("无要点时只提供新增入口", () => {
    const onChange = vi.fn();
    render(<BulletsEditor bullets={[]} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "添加要点" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const [next] = onChange.mock.calls[0];
    expect(next).toHaveLength(1);
    expect(next[0].level).toBe(0);
  });

  it("带子节点的要点禁用缩进，叶子可缩进为上一个兄弟的子要点", () => {
    const onChange = vi.fn();
    // 行序：A（叶子）/ B（带子）/ B1（已在第二层）/ C（叶子）
    render(
      <BulletsEditor
        bullets={[
          { id: "a", text: "A", level: 0 },
          {
            id: "b",
            text: "B",
            level: 0,
            children: [{ id: "b1", text: "B1", level: 1 }],
          },
          { id: "c", text: "C", level: 0 },
        ]}
        onChange={onChange}
      />,
    );
    const indentBtns = screen.getAllByRole("button", {
      name: "缩进（降一级）",
    });
    // A 是第一个根节点、B 带子节点（缩进会把子树拖到超限）、B1 已在第二层
    expect((indentBtns[0] as HTMLButtonElement).disabled).toBe(true);
    expect((indentBtns[1] as HTMLButtonElement).disabled).toBe(true);
    expect((indentBtns[2] as HTMLButtonElement).disabled).toBe(true);
    // C 的上一个兄弟是 B，且 C 是叶子 → 可缩进
    expect((indentBtns[3] as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(indentBtns[3]);
    const [next] = onChange.mock.calls[0];
    expect(next).toHaveLength(2);
    expect(next[1].text).toBe("B");
    expect(next[1].children?.map((c: BulletNode) => c.text)).toEqual([
      "B1",
      "C",
    ]);
    expect(next[1].children?.[1].level).toBe(1);
  });

  it("升级按钮把子要点提为同级", () => {
    const onChange = vi.fn();
    render(<BulletsEditor bullets={tree()} onChange={onChange} />);
    const outdentBtns = screen.getAllByRole("button", {
      name: "升级（提一级）",
    });
    // 按钮按行序为 A / B / B1；A、B 均在根层所以禁用，只有 B1 可升级
    expect((outdentBtns[0] as HTMLButtonElement).disabled).toBe(true);
    expect((outdentBtns[1] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(outdentBtns[2]);
    const [next] = onChange.mock.calls[0];
    expect(next.map((n: BulletNode) => n.text)).toEqual(["A", "B", "B1"]);
    expect(next[2].level).toBe(0);
  });

  it("删除按钮移除对应节点", () => {
    const onChange = vi.fn();
    render(<BulletsEditor bullets={tree()} onChange={onChange} />);
    const delBtns = screen.getAllByRole("button", { name: "删除要点" });
    fireEvent.click(delBtns[1]);
    const [next] = onChange.mock.calls[0];
    expect(next.map((n: BulletNode) => n.text)).toEqual(["A"]);
  });

  it("根层首行禁用缩进", () => {
    render(<BulletsEditor bullets={tree()} onChange={vi.fn()} />);
    const indentBtns = screen.getAllByRole("button", {
      name: "缩进（降一级）",
    });
    expect((indentBtns[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it("达到层级上限后禁用缩进与加子要点", () => {
    // 构造一个深度 2 的节点（level 2 已等于 MAX_BULLET_DEPTH）
    const deep: BulletNode[] = [
      {
        id: "l0",
        text: "L0",
        level: 0,
        children: [
          {
            id: "l1",
            text: "L1",
            level: 1,
            children: [{ id: "l2", text: "L2", level: 2 }],
          },
        ],
      },
    ];
    render(<BulletsEditor bullets={deep} onChange={vi.fn()} />);
    const childBtns = screen.getAllByRole("button", { name: "添加子要点" });
    expect((childBtns[2] as HTMLButtonElement).disabled).toBe(true);
    const indentBtns = screen.getAllByRole("button", {
      name: "缩进（降一级）",
    });
    expect((indentBtns[2] as HTMLButtonElement).disabled).toBe(true);
  });

  it("文本编辑防抖 300ms 后回传", () => {
    vi.useFakeTimers();
    try {
      const onChange = vi.fn();
      render(<BulletsEditor bullets={tree()} onChange={onChange} />);
      fireEvent.change(screen.getByDisplayValue("A"), {
        target: { value: "A改" },
      });
      // 防抖窗口内不应回传
      expect(onChange).not.toHaveBeenCalled();
      vi.advanceTimersByTime(300);
      expect(onChange).toHaveBeenCalledTimes(1);
      const [next] = onChange.mock.calls[0];
      expect(next.some((n: BulletNode) => n.text === "A改")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("提示文案说明改完要点需要重画", () => {
    render(<BulletsEditor bullets={tree()} onChange={vi.fn()} />);
    expect(screen.getByText(/需点「重画本页」/)).toBeTruthy();
  });
});
