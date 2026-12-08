import type { BulletNode } from "@/types/deck";

/**
 * 嵌套要点的纯函数树操作。
 *
 * 为什么单独抽出来：层级编辑是一堆指针操作（缩进=把节点挂到上一个兄弟的
 * children 里，升级=从父节点的 children 移到父节点之后），写在组件里没法
 * 覆盖边界，改错一次就会静默丢要点或把要点复制成两份。这里全部写成
 * 不可变纯函数并单独测。
 *
 * 寻址约定：`path` 是从根开始的索引链，`[0, 1]` 表示「第 1 个根节点的
 * 第 2 个子节点」。根层的父路径用空数组 `[]` 表示。
 */

/**
 * 层级上限：最深允许的 level 下标，1 = 两层要点（level 0 / 1）。
 *
 * 为何是 1 而不是 2：全仓三个 schema 各自独立地把要点形状钉在两层——
 * `services/outline.ts`（大纲 LLM 出口）、`services/content.ts`（页面内容 LLM 出口）
 * 的 children 都只声明到 `{text, level: 1|2}` 且不再带 children。存储层虽已改成
 * 递归（不再静默剥离递给它的数据），但生成与导入根本产不出第三层。
 * 编辑器若允许造出第三层，就是造出一个别的层承载不了的数据形状：
 * 存盘后被其他 schema 剥掉，或 level 与 children 结构互相矛盾。
 * 因此上限对齐系统契约，而不是对齐 BulletNode.level 的类型宽容度。
 */
export const MAX_BULLET_DEPTH = 1;

export interface FlatBullet {
  node: BulletNode;
  /** 从根到该节点的索引链 */
  path: number[];
  /** 深度 = path.length，0 为一级要点 */
  depth: number;
}

/** 深度是否还允许再缩进一层 */
export function canIndent(depth: number): boolean {
  return depth < MAX_BULLET_DEPTH;
}

/**
 * 子树的相对深度：叶子为 0，带一层子节点为 1，以此类推。
 *
 * 缩进的可行性不能只看被移动节点自己的深度——它拖走的整棵子树会跟着走。
 */
function subtreeRelativeDepth(node: BulletNode): number {
  if (!node.children || node.children.length === 0) return 0;
  return 1 + Math.max(...node.children.map(subtreeRelativeDepth));
}

/** 展平为带路径的行列表，供 UI 逐行渲染 */
export function flattenBullets(nodes: BulletNode[]): FlatBullet[] {
  const rows: FlatBullet[] = [];
  const walk = (list: BulletNode[], path: number[], depth: number) => {
    list.forEach((node, i) => {
      rows.push({ node, path: [...path, i], depth });
      if (node.children && node.children.length > 0) {
        walk(node.children, [...path, i], depth + 1);
      }
    });
  };
  walk(nodes, [], 0);
  return rows;
}

/** 按路径取节点；取不到返回 null */
function getAt(nodes: BulletNode[], path: number[]): BulletNode | null {
  let list = nodes;
  let node: BulletNode | null = null;
  for (const idx of path) {
    node = list[idx];
    if (!node) return null;
    list = node.children ?? [];
  }
  return node;
}

/** 不可变地替换路径上的节点；路径不存在时原样返回 */
function updateAt(
  nodes: BulletNode[],
  path: number[],
  updater: (node: BulletNode) => BulletNode,
): BulletNode[] {
  if (path.length === 0) return nodes;
  const [head, ...rest] = path;
  return nodes.map((node, i) => {
    if (i !== head) return node;
    if (rest.length === 0) return updater(node);
    return {
      ...node,
      children: updateAt(node.children ?? [], rest, updater),
    };
  });
}

/**
 * 不可变地移除路径上的节点。
 * 逐层递归定位：命中末索引时返回 null 交由 flatMap 丢弃，否则深入该节点的
 * children 继续删。空 children 壳由 normalizeAt 统一清成 undefined。
 */
function removeAt(nodes: BulletNode[], path: number[]): BulletNode[] {
  if (path.length === 0) return [];
  const [head, ...rest] = path;
  return nodes
    .map<BulletNode | null>((node, i) => {
      if (i !== head) return node;
      if (rest.length === 0) return null;
      return { ...node, children: removeAt(node.children ?? [], rest) };
    })
    .filter((n): n is BulletNode => n !== null);
}

/**
 * 把 level 重算为实际深度，并把空 children 清成 undefined。
 *
 * level 与 children 是两套并存的层级表达：children 决定结构（预览递归、
 * deck-patch 映射都走它），level 是类型里保留的冗余字段。两者不一致时下游
 * 读到的是错层级，所以每次结构变更后统一按深度重算。
 */
function normalizeAt(nodes: BulletNode[], depth: number): BulletNode[] {
  const level = (depth > MAX_BULLET_DEPTH ? MAX_BULLET_DEPTH : depth) as
    0 | 1 | 2;
  return nodes.map((node) => ({
    ...node,
    level,
    children:
      node.children && node.children.length > 0
        ? normalizeAt(node.children, depth + 1)
        : undefined,
  }));
}

/**
 * 导出供外部使用：存量 deck 里 level 与 children 可能不一致（早期生成链路
 * 只写 level），加载后可以过一遍把两者对齐。
 */
export function normalizeLevels(nodes: BulletNode[]): BulletNode[] {
  return normalizeAt(nodes, 0);
}

/** 修改要点文本 */
export function setBulletText(
  nodes: BulletNode[],
  path: number[],
  text: string,
): BulletNode[] {
  return normalizeAt(
    updateAt(nodes, path, (node) => ({ ...node, text })),
    0,
  );
}

/** 在 parentPath 的第 index 个位置插入（parentPath 为 [] 时插入根层） */
export function insertBullet(
  nodes: BulletNode[],
  parentPath: number[],
  index: number,
  node: BulletNode,
): BulletNode[] {
  const place = (list: BulletNode[]): BulletNode[] => {
    const next = [...list];
    next.splice(Math.max(0, Math.min(index, next.length)), 0, node);
    return next;
  };
  if (parentPath.length === 0) return normalizeAt(place(nodes), 0);
  return normalizeAt(
    updateAt(nodes, parentPath, (parent) => ({
      ...parent,
      children: place(parent.children ?? []),
    })),
    0,
  );
}

/** 在指定节点之后插入同级要点 */
export function insertSibling(
  nodes: BulletNode[],
  path: number[],
  node: BulletNode,
): BulletNode[] {
  if (path.length === 0) return normalizeAt([node, ...nodes], 0);
  return insertBullet(
    nodes,
    path.slice(0, -1),
    path[path.length - 1] + 1,
    node,
  );
}

/**
 * 在指定节点下追加子要点（已达层级上限时原样返回）。
 *
 * 注意用 `>` 而不是 `>=`：子节点的深度恰好等于 path.length（父节点深度
 * 是 path.length - 1），所以判据是「path.length 是否超过上限」。
 * 写成 `>=` 会多拒一层——例如给一个已在第二层的要点加子要点。
 */
export function insertChild(
  nodes: BulletNode[],
  path: number[],
  node: BulletNode,
): BulletNode[] {
  const target = getAt(nodes, path);
  if (!target) return nodes;
  if (path.length > MAX_BULLET_DEPTH) return nodes;
  return normalizeAt(
    updateAt(nodes, path, (t) => ({
      ...t,
      children: [...(t.children ?? []), node],
    })),
    0,
  );
}

/** 删除指定要点 */
export function removeBullet(
  nodes: BulletNode[],
  path: number[],
): BulletNode[] {
  return normalizeAt(removeAt(nodes, path), 0);
}

/**
 * 缩进：把节点变成上一个兄弟节点的子要点。
 * 没有上一个兄弟、或缩进后会超出层级上限时原样返回（UI 此时也禁用按钮）。
 *
 * 实现要点：先「摘出自身」再挂到兄弟的 children，两步用的是同一个原节点对象。
 * 若直接从原树复制一份挂过去，节点会同时留在原位和新位置（变成两份）。
 *
 * 上限校验必须连子树一起算：只查被移动节点自己的深度会放过「depth-1 节点带
 * depth-2 子节点」的情况，缩进后子层会落到 level 3，而 normalizeAt 会把超限
 * 的 level 夹紧到 2，于是父与子同时是 level 2——level 与 children 结构矛盾。
 * 宁可拒绝这次缩进，也不要产出一棵自相矛盾的树。
 *
 * 注意 path.length 与 depth 差一：flattenBullets 里根节点的 depth 是 0、
 * path 是 [i]，所以 path.length = depth + 1。缩进后新深度 = path.length（而不是
 * path.length + 1），写成后者会把「根节点带一层子节点」这种合法缩进误拒。
 */
export function indentBullet(
  nodes: BulletNode[],
  path: number[],
): BulletNode[] {
  if (path.length === 0) return nodes;
  const index = path[path.length - 1];
  if (index === 0) return nodes;

  const node = getAt(nodes, path);
  if (!node) return nodes;

  // 缩进后最深子层 = path.length + 子树相对深度
  if (path.length + subtreeRelativeDepth(node) > MAX_BULLET_DEPTH) {
    return nodes;
  }

  const parentPath = path.slice(0, -1);
  const siblings =
    parentPath.length === 0
      ? nodes
      : (getAt(nodes, parentPath)?.children ?? []);
  if (!siblings[index - 1]) return nodes;

  const detached = removeAt(nodes, path);
  const prevPath = [...parentPath, index - 1];
  return normalizeAt(
    updateAt(detached, prevPath, (p) => ({
      ...p,
      children: [...(p.children ?? []), node],
    })),
    0,
  );
}

/**
 * 升级（反缩进）：把节点从父节点的 children 移到父节点之后，成为其同级。
 * 已在根层或一级时原样返回。
 */
export function outdentBullet(
  nodes: BulletNode[],
  path: number[],
): BulletNode[] {
  // path.length < 2 说明父节点就是根，已是同级
  if (path.length < 2) return nodes;
  const node = getAt(nodes, path);
  if (!node) return nodes;

  const parentPath = path.slice(0, -1);
  const grandParentPath = parentPath.slice(0, -1);
  const parentIndex = parentPath[parentPath.length - 1];

  const detached = removeAt(nodes, path);
  const placeAfterParent = (list: BulletNode[]): BulletNode[] => {
    const next = [...list];
    next.splice(parentIndex + 1, 0, node);
    return next;
  };

  if (grandParentPath.length === 0) {
    return normalizeAt(placeAfterParent(detached), 0);
  }
  return normalizeAt(
    updateAt(detached, grandParentPath, (g) => ({
      ...g,
      children: placeAfterParent(g.children ?? []),
    })),
    0,
  );
}

/** 生成新要点节点（id 只需在 deck 内唯一） */
export function makeBullet(text = ""): BulletNode {
  const rand = Math.random().toString(36).slice(2, 8);
  return {
    id: `b${Date.now().toString(36)}${rand}`,
    text,
    level: 0,
  };
}
