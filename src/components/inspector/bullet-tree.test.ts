import { describe, it, expect } from "vitest";
import type { BulletNode } from "@/types/deck";
import {
  flattenBullets,
  setBulletText,
  insertBullet,
  insertSibling,
  insertChild,
  removeBullet,
  indentBullet,
  outdentBullet,
  normalizeLevels,
  makeBullet,
  canIndent,
  MAX_BULLET_DEPTH,
} from "@/components/inspector/bullet-tree";

/** 只保留结构，便于断言（忽略 id 与 level） */
function shape(nodes: BulletNode[]): unknown {
  return nodes.map((n) => ({
    text: n.text,
    level: n.level,
    children: n.children ? shape(n.children) : undefined,
  }));
}

const tree = (): BulletNode[] => [
  { id: "a", text: "A", level: 0 },
  {
    id: "b",
    text: "B",
    level: 0,
    children: [{ id: "b1", text: "B1", level: 1 }],
  },
  { id: "c", text: "C", level: 0 },
];

describe("flattenBullets", () => {
  it("深度优先展平并带出路径与深度", () => {
    expect(flattenBullets(tree())).toEqual([
      { node: expect.objectContaining({ text: "A" }), path: [0], depth: 0 },
      { node: expect.objectContaining({ text: "B" }), path: [1], depth: 0 },
      { node: expect.objectContaining({ text: "B1" }), path: [1, 0], depth: 1 },
      { node: expect.objectContaining({ text: "C" }), path: [2], depth: 0 },
    ]);
  });

  it("空数组返回空列表", () => {
    expect(flattenBullets([])).toEqual([]);
  });
});

describe("setBulletText", () => {
  it("只改目标节点文本，其它不动", () => {
    const next = setBulletText(tree(), [1, 0], "B1改");
    expect(shape(next)).toEqual([
      { text: "A", level: 0, children: undefined },
      {
        text: "B",
        level: 0,
        children: [{ text: "B1改", level: 1, children: undefined }],
      },
      { text: "C", level: 0, children: undefined },
    ]);
  });

  it("路径不存在时原样返回", () => {
    const original = tree();
    expect(setBulletText(original, [9], "x")).toEqual(original);
  });
});

describe("insert*", () => {
  it("insertBullet 在根层指定位置插入", () => {
    const next = insertBullet(tree(), [], 1, makeBullet("新"));
    expect(next.map((n) => n.text)).toEqual(["A", "新", "B", "C"]);
  });

  it("insertBullet 越界索引被夹到末尾", () => {
    const next = insertBullet(tree(), [], 99, makeBullet("末"));
    expect(next.map((n) => n.text)).toEqual(["A", "B", "C", "末"]);
  });

  it("insertSibling 插到目标之后", () => {
    const next = insertSibling(tree(), [1, 0], makeBullet("B1x"));
    const b = next[1];
    expect(b.children?.map((n) => n.text)).toEqual(["B1", "B1x"]);
  });

  it("insertChild 追加子要点并重算层级", () => {
    const next = insertChild(tree(), [0], makeBullet("A1"));
    expect(next[0].children?.[0]).toMatchObject({ text: "A1", level: 1 });
  });

  it("insertChild 在层级上限处拒绝插入", () => {
    // 两层契约：给已在第二层的要点（path.length === MAX + 1）再挂子要点必须拒绝
    const twoLevel: BulletNode[] = [
      {
        id: "l0",
        text: "L0",
        level: 0,
        children: [{ id: "l1", text: "L1", level: 1 }],
      },
    ];
    expect(insertChild(twoLevel, [0, 0], makeBullet("L2"))).toEqual(twoLevel);
  });

  it("insertChild 允许给根节点加子要点（子深度刚好等于上限）", () => {
    // 这里曾经被 `>=` 多拒一层：子节点深度就是 path.length，
    // path.length === MAX_BULLET_DEPTH 仍是合法的。
    const next = insertChild(
      [{ id: "a", text: "A", level: 0 }],
      [0],
      makeBullet("A1"),
    );
    expect(next[0].children?.[0]).toMatchObject({ text: "A1", level: 1 });
  });
});

describe("removeBullet", () => {
  it("删除根节点", () => {
    expect(removeBullet(tree(), [0]).map((n) => n.text)).toEqual(["B", "C"]);
  });

  it("删除子节点后清掉空 children", () => {
    const next = removeBullet(tree(), [1, 0]);
    expect(next[1].children).toBeUndefined();
  });

  it("清空整棵树返回空数组", () => {
    expect(removeBullet(tree(), [])).toEqual([]);
  });
});

describe("indentBullet", () => {
  it("把叶子缩进为上一个兄弟的子要点", () => {
    const flat: BulletNode[] = [
      { id: "a", text: "A", level: 0 },
      { id: "b", text: "B", level: 0 },
      { id: "c", text: "C", level: 0 },
    ];
    const next = indentBullet(flat, [1]);
    expect(shape(next)).toEqual([
      { text: "A", level: 0, children: [{ text: "B", level: 1 }] },
      { text: "C", level: 0, children: undefined },
    ]);
  });

  it("缩进后不会把节点留在原位（移动而非复制）", () => {
    const next = indentBullet(tree(), [2]);
    // C 从根层消失，只存在于 B 的 children 里
    expect(next.map((n) => n.text)).toEqual(["A", "B"]);
    expect(next[1].children?.map((n) => n.text)).toEqual(["B1", "C"]);
  });

  it("第一个根节点无法缩进", () => {
    expect(indentBullet(tree(), [0])).toEqual(tree());
  });

  it("带子节点的要点不能缩进（上限要连子树一起算）", () => {
    // 只查被移动节点自己的深度会放过这个用例：根节点 path.length=1，
    // 两层契约下它自己缩进到 level 1 看上去合法，但它拖走的 B1 会落到 level 2
    // ——超出 MAX_BULLET_DEPTH，而 normalizeAt 只会把超限 level 夹紧，
    // 于是父与子同时是 level 1，level 与 children 结构自相矛盾。
    // 宁可拒绝这次缩进，也不要产出一棵自相矛盾的树。
    const withChild: BulletNode[] = [
      { id: "a", text: "A", level: 0 },
      {
        id: "b",
        text: "B",
        level: 0,
        children: [{ id: "b1", text: "B1", level: 1 }],
      },
    ];
    expect(indentBullet(withChild, [1])).toEqual(withChild);
  });

  it("已在第二层的叶子无法再缩进", () => {
    const next = indentBullet(tree(), [1, 0]);
    expect(next).toEqual(tree());
  });
});

describe("outdentBullet", () => {
  it("把子要点提到父节点之后成为同级", () => {
    const next = outdentBullet(tree(), [1, 0]);
    expect(shape(next)).toEqual([
      { text: "A", level: 0, children: undefined },
      { text: "B", level: 0, children: undefined },
      { text: "B1", level: 0, children: undefined },
      { text: "C", level: 0, children: undefined },
    ]);
  });

  it("根层节点无法再升级", () => {
    expect(outdentBullet(tree(), [0])).toEqual(tree());
  });

  it("一级要点无法升级（已在根）", () => {
    expect(outdentBullet(tree(), [1])).toEqual(tree());
  });
});

describe("normalizeLevels", () => {
  it("level 被重算为实际深度", () => {
    const wrong: BulletNode[] = [
      { id: "x", text: "X", level: 2 },
      {
        id: "y",
        text: "Y",
        level: 0,
        children: [{ id: "y1", text: "Y1", level: 0 }],
      },
    ];
    expect(shape(normalizeLevels(wrong))).toEqual([
      { text: "X", level: 0, children: undefined },
      {
        text: "Y",
        level: 0,
        children: [{ text: "Y1", level: 1, children: undefined }],
      },
    ]);
  });

  it("清掉空 children 壳", () => {
    expect(
      normalizeLevels([{ id: "x", text: "X", level: 0, children: [] }]),
    ).toEqual([{ id: "x", text: "X", level: 0 }]);
  });
});

describe("canIndent", () => {
  it("上限内可缩进，达到上限不可", () => {
    expect(canIndent(0)).toBe(true);
    expect(canIndent(MAX_BULLET_DEPTH - 1)).toBe(true);
    expect(canIndent(MAX_BULLET_DEPTH)).toBe(false);
  });
});
