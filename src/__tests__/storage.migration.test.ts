import { describe, it, expect } from "vitest";
import { parseStoredDeck } from "@/services/storage/deck-parse";

function makeV1Deck() {
  return JSON.stringify({
    id: "test-1",
    version: 1,
    title: "V1 测试",
    design: {
      mode: "briefing",
      visualStyle: "soft-rounded",
      palette: "business-blue",
    },
    slides: [
      { id: "", layout: "cover", title: "封面" },
      {
        layout: "content",
        title: "内容页",
        bullets: [
          {
            id: "",
            text: "旧要点",
            level: 0,
            children: [{ id: "", text: "子要点", level: 1 }],
          },
        ],
        items: [{ title: "项", bullets: ["b1"] }],
      },
      { layout: "unknown", title: "坏布局" },
    ],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
}

describe("parseStoredDeck", () => {
  it("解析有效 v2 deck", () => {
    const deck = {
      id: "test",
      version: 2,
      title: "测试",
      design: {
        mode: "briefing",
        visualStyle: "soft-rounded",
        palette: "business-blue",
      },
      slides: [{ id: "s1", layout: "cover", title: "封面" }],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const result = parseStoredDeck(JSON.stringify(deck));
    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();
  });

  it("v1 deck 迁移到 v2", () => {
    const raw = makeV1Deck();
    const result = parseStoredDeck(raw);
    expect(result.success).toBe(true);
    expect(result.migrated).toBe(true);
    expect(result.data?.version).toBe(2);
  });

  it("迁移中补缺失的 id", () => {
    const raw = makeV1Deck();
    const result = parseStoredDeck(raw);
    expect(result.success).toBe(true);
    for (const slide of result.data?.slides ?? []) {
      expect(slide.id).toBeTruthy();
      expect(slide.id).not.toBe("");
      for (const bullet of slide.bullets ?? []) {
        expect(bullet.id).toBeTruthy();
        expect(bullet.id).not.toBe("");
        for (const child of bullet.children ?? []) {
          expect(child.id).toBeTruthy();
        }
      }
    }
  });

  it("修复中回退无效 layout", () => {
    const raw = makeV1Deck();
    const result = parseStoredDeck(raw);
    const slides = result.data?.slides ?? [];
    const badLayoutSlide = slides.find((s) => s.title === "坏布局");
    expect(badLayoutSlide?.layout).toBe("content");
  });

  it("未知未来版本拒绝解析", () => {
    const deck = {
      id: "future",
      version: 99,
      title: "未来版",
      design: {
        mode: "briefing",
        visualStyle: "soft-rounded",
        palette: "business-blue",
      },
      slides: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const result = parseStoredDeck(JSON.stringify(deck));
    expect(result.success).toBe(false);
    expect(result.futureVersion).toBe(true);
  });

  it("非法 JSON 返回错误", () => {
    const result = parseStoredDeck("not json");
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });
});

/**
 * 端到端回归：SVG 设计真相必须能完整走通「序列化 → parseStoredDeck」这条
 * 每次打开项目的必经链路。
 *
 * 单测 `deck-repair.test.ts` 守的是 repairDeck 本身；这里守的是真正的加载
 * 入口（parseStoredDeck = JSON.parse → migrate → repair → zod safeParse）。
 * 两处都过才算「重开项目不丢 SVG」成立——中间任何一环把字段吃掉都会在这里暴露。
 */
describe("parseStoredDeck 保留 X1 SVG 设计真相（端到端）", () => {
  const design = {
    mode: "pyramid",
    visualStyle: "swiss-minimal",
    palette: "business-blue",
  };

  it("加载后 slide.svg / svgStale 与 deck 级放映设置都还在", () => {
    const svg =
      '<svg viewBox="0 0 1280 720"><text x="10" y="20">标题</text></svg>';
    const stored = {
      id: "deck-1",
      version: 2,
      title: "测试项目",
      design,
      transition: "slide",
      entranceAnimation: true,
      slides: [
        { id: "s1", layout: "cover", title: "封面", svg, svgStale: true },
        { id: "s2", layout: "content", title: "正文" },
      ],
      createdAt: 1,
      updatedAt: 2,
    };

    const result = parseStoredDeck(JSON.stringify(stored));

    expect(result.success).toBe(true);
    expect(result.data?.slides[0].svg).toBe(svg);
    expect(result.data?.slides[0].svgStale).toBe(true);
    expect(result.data?.slides[1].svg).toBeUndefined();
    expect(result.data?.transition).toBe("slide");
    expect(result.data?.entranceAnimation).toBe(true);
  });
});

/**
 * 超出两层的要点也必须能完整往返。
 *
 * 存储层的 zod schema 曾只把 children 声明到第二层。zod 默认剥离未声明的键，
 * 而 parseStoredDeck 返回的是剥离后的 result.data，于是超出两层的要点
 * 在重新加载时被静默丢弃——用户看到的是「存盘后子要点消失」。
 * DECK_SCHEMA_COVERS_MODEL 只比顶层键，抓不到这类深层结构缺口。
 *
 * 注意这里测三层是**防御性**的：当前编辑器只允许两层（MAX_BULLET_DEPTH = 1，
 * 对齐全仓 schema 契约），生成与导入也产不出第三层。但存储层不应该静默
 * 销毁递给它的数据：类型本身就是递归的，schema 没理由比类型窄。
 * 这个用例守的是那条不变量，而不是某个 UI 当前能做到什么。
 */
describe("parseStoredDeck 保留嵌套要点层级", () => {
  it("超出两层时在存盘往返后不丢节点", () => {
    const stored = {
      id: "deck-nested",
      version: 2,
      title: "嵌套测试",
      design: {
        mode: "briefing",
        visualStyle: "soft-rounded",
        palette: "business-blue",
      },
      slides: [
        {
          id: "s1",
          layout: "content",
          title: "正文",
          bullets: [
            {
              id: "b1",
              text: "第一层",
              level: 0,
              children: [
                {
                  id: "b1-1",
                  text: "第二层",
                  level: 1,
                  children: [
                    { id: "b1-1-1", text: "第三层", level: 2 },
                    { id: "b1-1-2", text: "第三层之二", level: 2 },
                  ],
                },
              ],
            },
          ],
        },
      ],
      createdAt: 1,
      updatedAt: 2,
    };

    const result = parseStoredDeck(JSON.stringify(stored));

    expect(result.success).toBe(true);
    const bullets = result.data?.slides[0].bullets;
    expect(bullets).toHaveLength(1);
    const child = bullets?.[0].children?.[0];
    // 关键断言：第三层不能丢
    expect(child?.children?.map((c) => c.text)).toEqual([
      "第三层",
      "第三层之二",
    ]);
  });
});
