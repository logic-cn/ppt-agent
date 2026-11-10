/**
 * 语义角色 ↔ 布局映射的单一事实源守卫。
 *
 * `ROLE_TO_LAYOUT`（role→layout）与 `LAYOUT_TO_ROLE`（layout→role，重画单页时反查）
 * 必须成对维护：新增 `SlideLayout` 时 `LAYOUT_TO_ROLE` 是
 * `Record<SlideLayout, SemanticRole>`，缺键会**编译报错**（而不是像历史实现那样
 * 在 store 里手写一个 Set、未知值静默降级为 content）。
 *
 * 本文件用运行时遍历兜住另一半：`layouts.ts` 的 `SLIDE_LAYOUTS` 增项时，
 * 即便某处用了 `as` 绕过编译守卫，这里也会红。
 */
import { describe, it, expect } from "vitest";
import { SLIDE_LAYOUTS, isSlideLayout } from "./layouts";
import type { SlideLayout } from "./layouts";
import {
  SEMANTIC_ROLES,
  ROLE_TO_LAYOUT,
  LAYOUT_TO_ROLE,
  semanticRoleToLayout,
  layoutToSemanticRole,
} from "./page-plan";
import type { SemanticRole } from "./page-plan";

describe("LAYOUT_TO_ROLE 完整性（Record<SlideLayout, …> 守卫的运行时镜像）", () => {
  it("SLIDE_LAYOUTS 每一项都有反查角色", () => {
    for (const layout of SLIDE_LAYOUTS) {
      expect(LAYOUT_TO_ROLE).toHaveProperty(layout);
      expect(LAYOUT_TO_ROLE[layout]).toBeTruthy();
    }
  });

  it("LAYOUT_TO_ROLE 的键集合与 SLIDE_LAYOUTS 完全一致（无遗漏、无多余）", () => {
    expect(Object.keys(LAYOUT_TO_ROLE).sort()).toEqual(
      [...SLIDE_LAYOUTS].sort(),
    );
  });

  it("每一项的值都是合法 SemanticRole", () => {
    for (const layout of SLIDE_LAYOUTS) {
      expect(SEMANTIC_ROLES).toContain(LAYOUT_TO_ROLE[layout]);
    }
  });

  it("ROLE_TO_LAYOUT 的键集合与 SEMANTIC_ROLES 完全一致", () => {
    expect(Object.keys(ROLE_TO_LAYOUT).sort()).toEqual(
      [...SEMANTIC_ROLES].sort(),
    );
  });
});

describe("layout → role → layout 往返一致性", () => {
  /**
   * 往返不要求恒等（comparison/process 是多对一），但必须满足：
   * layout 反查出的 role，再正查回去，得到的 layout 仍然是**该 role 的规范 layout**；
   * 即 layout→role→layout 是一个幂等投影（第二次应用不再变化）。
   */
  it.each(SLIDE_LAYOUTS)("%s 的 layout→role→layout 投影幂等", (layout) => {
    const role = layoutToSemanticRole(layout);
    const roundTripped = semanticRoleToLayout(role);
    // 正查结果必须是合法布局
    expect(isSlideLayout(roundTripped)).toBe(true);
    // 再走一圈与走一圈结果相同（幂等）
    expect(semanticRoleToLayout(layoutToSemanticRole(roundTripped))).toBe(
      roundTripped,
    );
  });

  it.each(SEMANTIC_ROLES)("%s 的 role→layout→role 投影幂等", (role) => {
    const layout = semanticRoleToLayout(role);
    expect(isSlideLayout(layout)).toBe(true);
    const back = layoutToSemanticRole(layout);
    expect(SEMANTIC_ROLES).toContain(back);
    // 以 back 为起点再正查，布局不再变化（多对一映射的不动点性质）
    expect(semanticRoleToLayout(back)).toBe(layout);
  });

  it("只有 process 会被反查归并（comparison 经 two-column 可无损往返）", () => {
    // comparison → two-column → comparison ✓（无损）
    expect(layoutToSemanticRole(semanticRoleToLayout("comparison"))).toBe(
      "comparison",
    );
    // process → content → content ✗（多对一归并，这是设计上的唯一有损项：
    // content 是 process 的规范布局，反查无法区分原本是 process 还是 content）
    expect(semanticRoleToLayout("process")).toBe("content");
    expect(layoutToSemanticRole("content")).toBe("content");

    const lossy: SemanticRole[] = ["process"];
    const preserved = SEMANTIC_ROLES.filter((r) => !lossy.includes(r));
    const mappedToItself = SEMANTIC_ROLES.filter(
      (role) => layoutToSemanticRole(semanticRoleToLayout(role)) === role,
    );
    expect(mappedToItself.sort()).toEqual(preserved.sort());
  });
});

describe("显式映射语义正确性（回归：不得静默降级）", () => {
  it("语义化布局反查到对应角色，而不是 content", () => {
    expect(layoutToSemanticRole("metrics")).toBe("metrics");
    expect(layoutToSemanticRole("quote")).toBe("quote");
    expect(layoutToSemanticRole("timeline")).toBe("timeline");
    expect(layoutToSemanticRole("cover")).toBe("cover");
    expect(layoutToSemanticRole("section")).toBe("section");
    expect(layoutToSemanticRole("closing")).toBe("closing");
  });

  it("two-column 反查为 comparison（而非 content）", () => {
    expect(layoutToSemanticRole("two-column")).toBe("comparison");
  });

  it("非语义化布局归 content", () => {
    for (const layout of [
      "content",
      "chart",
      "image",
      "cols-2",
      "cols-3",
      "cols-4",
      "cols-5",
      "cols-6",
    ] as SlideLayout[]) {
      expect(layoutToSemanticRole(layout)).toBe("content");
    }
  });

  it("未知/非法 layout 回退 content", () => {
    for (const bogus of ["", "cover-x", "COLUMNS", "two-columns"]) {
      expect(layoutToSemanticRole(bogus)).toBe("content");
    }
  });

  it("不回退到原型链继承来的键（toString/constructor/hasOwnProperty）", () => {
    for (const bogus of [
      "toString",
      "constructor",
      "hasOwnProperty",
      "__proto__",
    ]) {
      const role = layoutToSemanticRole(bogus);
      expect(role).toBe("content");
      expect(SEMANTIC_ROLES).toContain(role);
      // 不能返回函数/对象等非角色值
      expect(typeof role).toBe("string");
    }
  });
});
