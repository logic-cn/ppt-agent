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
    // path.length === MAX_BULLET_DEPTH 时不能再往下挂
    expect(insertChild(deep, [0, 0, 0], makeBullet("L3"))).toEqual(deep);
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
  it("把节点变成上一个兄弟的子要点", () => {
    // indent([1]) 缩进的是 B：它的上一个兄弟是 A，所以 B（连同自己的 B1）
    // 整体挂到 A 下面；C 不受影响，留在根层
    const next = indentBullet(tree(), [1]);
    expect(shape(next)).toEqual([
      {
        text: "A",
        level: 0,
        children: [
          {
            text: "B",
            level: 1,
            children: [{ text: "B1", level: 2, children: undefined }],
          },
        ],
      },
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

  it("达到层级上限后拒绝缩进", () => {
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
            children: [
              { id: "l2a", text: "L2a", level: 2 },
              { id: "l2b", text: "L2b", level: 2 },
            ],
          },
        ],
      },
    ];
    // [0,0,1] 的深度是 2，缩进会变成 3，必须拒绝
    expect(indentBullet(deep, [0, 0, 1])).toEqual(deep);
  });

  it("根节点带三层子树时不能缩进（上限要连子树一起算）", () => {
    // 只查被移动节点自己的深度会放过这个用例：根节点 path.length=1，
    // 「1 + 1 = 2」看起来刚好在上限内，但它拖走的子树已经占到 level 2，
    // 缩进后最深的 B1a 会落到 depth 3。normalizeAt 会把超限的 level 夹紧到 2，
    // 于是 B1 与 B1a 同时是 level 2——level 与 children 结构自相矛盾。
    const withSubtree: BulletNode[] = [
      { id: "a", text: "A", level: 0 },
      {
        id: "b",
        text: "B",
        level: 0,
        children: [
          {
            id: "b1",
            text: "B1",
            level: 1,
            children: [{ id: "b1a", text: "B1a", level: 2 }],
          },
        ],
      },
    ];
    expect(indentBullet(withSubtree, [1])).toEqual(withSubtree);
  });

  it("根节点带一层子树时仍可缩进（别把合法用例误拒）", () => {
    // path.length = depth + 1：缩进后新深度是 path.length 而不是 path.length + 1。
    // 算错这一步会把「根节点带子节点」这种完全合法的缩进误拒：
    // 1 + 1 = 2 刚好在上限内，缩进后 B1 落到 level 2。
    const oneLevel: BulletNode[] = [
      { id: "a", text: "A", level: 0 },
      {
        id: "b",
        text: "B",
        level: 0,
        children: [{ id: "b1", text: "B1", level: 1 }],
      },
    ];
    const next = indentBullet(oneLevel, [1]);
    expect(next.map((n) => n.text)).toEqual(["A"]);
    expect(shape(next)).toEqual([
      {
        text: "A",
        level: 0,
        children: [
          { text: "B", level: 1, children: [{ text: "B1", level: 2 }] },
        ],
      },
    ]);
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
