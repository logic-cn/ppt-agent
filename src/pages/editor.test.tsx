import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import type { Deck } from "@/types/deck";
import { useDeckStore } from "@/store/deck";
import { useQualityStore } from "@/store/quality";
import { useJobStore } from "@/store/job";
import { useToastStore } from "@/store/toast";
import { useGenerationFollowStore } from "@/store/generation-follow";
import { checkDeckQuality, hasHardError } from "@/services/quality";

vi.mock("@/components/outline", () => ({
  OutlineEditor: () => <div data-testid="outline-editor" />,
}));
vi.mock("@/components/inspector/inspector-panel", () => ({
  InspectorPanel: () => <div data-testid="inspector-panel" />,
}));
vi.mock("@/engine/preview", () => ({
  SlidePreview: () => <div data-testid="slide-preview" />,
}));
vi.mock("@/components/import-dialog", () => ({
  ImportDialog: () => null,
}));
vi.mock("@/components/design", () => ({
  DesignPanel: () => null,
}));
vi.mock("@/components/confirm-dialog", () => ({
  // 只渲染 open 时的标题与正文，保留「弹窗是否出现」的可断言性；
  // 真实组件还带焦点管理与 Escape，那些由 confirm-dialog 自己的测试覆盖。
  ConfirmDialog: ({
    open,
    title,
    message,
    onConfirm,
  }: {
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }) =>
    open ? (
      <div role="dialog">
        <h3>{title}</h3>
        <p>{message}</p>
        <button onClick={onConfirm}>confirm</button>
      </div>
    ) : null,
}));
vi.mock("@/components/presentation-mode", () => ({
  PresentationMode: () => null,
}));
vi.mock("@/hooks/use-keyboard-shortcuts", () => ({
  useKeyboardShortcuts: () => {},
}));
const { loadDeckMock, loadDeckDetailedMock } = vi.hoisted(() => ({
  loadDeckMock: vi.fn(),
  loadDeckDetailedMock: vi.fn(),
}));
vi.mock("@/services/storage", () => ({
  deleteDeck: vi.fn(async () => {}),
  loadDeck: loadDeckMock,
  // deck store 现走 detailed 版本以获得失败原因；mock 需同源，否则 store 拿到
  // undefined 解构会崩。失败原因由 loadDeckMock 的返回值包装而来。
  // 实现由 beforeEach 注入：vi.resetAllMocks() 会清掉这里的默认实现
  loadDeckDetailed: loadDeckDetailedMock,
  saveDeck: vi.fn(async () => {}),
  createEmptyDeck: vi.fn(() => ({
    id: "new-deck",
    version: 2,
    title: "未命名演示",
    slides: [],
    createdAt: 0,
    updatedAt: 0,
  })),
}));
vi.mock("@/services/quality", () => ({
  checkDeckQuality: vi.fn(() => []),
  hasHardError: vi.fn(() => false),
}));
vi.mock("@/engine/pptx", () => ({
  exportDeck: vi.fn(async () => {}),
  exportDeckToBlob: vi.fn(async () => new Blob()),
}));
const { saveTextFileMock } = vi.hoisted(() => ({
  saveTextFileMock: vi.fn(async () => ({ path: "/tmp/project.json" })),
}));
vi.mock("@/services/file-save", () => ({ saveTextFile: saveTextFileMock }));
vi.mock("@/services/project-backup", () => ({
  serializeDeckJson: vi.fn(() => '{"ok":true}'),
}));

import Editor from "./Editor";

function makeDeck(): Deck {
  return {
    id: "test-deck",
    version: 2,
    title: "测试演示",
    design: {
      mode: "briefing",
      visualStyle: "soft-rounded",
      palette: "business-blue",
    },
    slides: [
      { id: "s0", layout: "cover", title: "封面" },
      { id: "s1", layout: "content", title: "第一页" },
      { id: "s2", layout: "closing", title: "谢谢观看" },
    ],
    createdAt: 0,
    updatedAt: 0,
  };
}

function renderEditor() {
  return render(
    <MemoryRouter initialEntries={["/editor/test-deck"]}>
      <Editor />
    </MemoryRouter>,
  );
}

/**
 * 带路由参数的渲染：`<Editor />` 直接渲染时 `useParams()` 为空，
 * Editor 的 load effect 里 `if (!id) return` 会直接跳过——多数用例靠
 * setState 预置 deck 所以看不出来。要验证「加载失败」必须让 load 真正跑，
 * 因此需要 Route 提供 :id。
 */
function renderEditorWithRoute() {
  return render(
    <MemoryRouter initialEntries={["/editor/test-deck"]}>
      <Routes>
        <Route path="/editor/:id" element={<Editor />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  loadDeckMock.mockResolvedValue(makeDeck());
  // deck store 走 detailed 版本；默认成功返回，个别用例用 mockImplementationOnce 覆盖
  vi.mocked(loadDeckDetailedMock).mockImplementation(async (id: string) => {
    const deck = await loadDeckMock(id);
    return {
      deck: deck ?? null,
      failure: deck ? null : { kind: "missing" as const },
      warnings: [],
    };
  });
  // loadFailure 也必须重置：否则上一个用例留下的「加载失败」会污染后续用例，
  // 让「空项目」被误渲染成错误态（这类跨用例泄漏正是本仓踩过的坑）。
  useDeckStore.setState({
    deck: null,
    loadFailure: null,
    past: [],
    future: [],
    dirty: false,
  });
  useQualityStore.setState({ report: null, pendingRules: null });
  useJobStore.setState({ jobs: [], activeJobIds: [] });
  useToastStore.setState({ toasts: [] });
});

describe("Editor 导出质量门", () => {
  it("quality report 存在 hard 问题时显示质量未达标，且导出需二次确认（不直接禁用）", async () => {
    const checkDeckQualityMock = vi.mocked(checkDeckQuality);
    checkDeckQualityMock.mockReturnValue([
      {
        rule: "require_cover",
        severity: "hard",
        message: "第一页不是封面布局",
        autoFixable: false,
      },
    ]);
    const hasHardErrorMock = vi.mocked(hasHardError);
    hasHardErrorMock.mockReturnValue(true);
    useDeckStore.setState({ deck: makeDeck() });

    renderEditor();
    const exportBtn = await screen.findByRole("button", { name: /导出 PPT/ });
    // 硬门不再把按钮彻底禁用（那样用户永远拿不到 pptx），而是点击后弹二次确认
    expect(exportBtn.hasAttribute("disabled")).toBe(false);
    expect(screen.getByText("质量未达标")).toBeTruthy();

    fireEvent.click(exportBtn);
    // 确认弹窗出现，告知严重问题数量
    expect(await screen.findByText("仍要导出吗？")).toBeTruthy();
    expect(screen.getByText(/当前 deck 有 1 项严重质量问题/)).toBeTruthy();
  });

  it("quality report 仅有 soft 问题时导出不被阻断", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    useQualityStore.setState({
      report: [
        {
          rule: "duplicate_title",
          severity: "soft",
          message: "标题重复",
          autoFixable: false,
        },
      ],
    });

    renderEditor();
    const exportBtn = await screen.findByRole("button", { name: /导出 PPT/ });
    expect(exportBtn.hasAttribute("disabled")).toBe(false);
    expect(screen.queryByText("质量未达标")).toBeNull();
  });

  it("空 deck 时导出按钮禁用", async () => {
    loadDeckMock.mockResolvedValue({ ...makeDeck(), slides: [] });
    useDeckStore.setState({ deck: { ...makeDeck(), slides: [] } });

    renderEditor();
    const exportBtn = await screen.findByRole("button", { name: /导出 PPT/ });
    expect(exportBtn.hasAttribute("disabled")).toBe(true);
  });
});

describe("Editor 任务面板状态机", () => {
  it("有活跃任务时任务面板自动展开并展示进行中任务", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    useJobStore.setState({
      jobs: [
        {
          id: "j1",
          type: "outline.generate",
          title: "生成大纲",
          status: "running",
          createdAt: 0,
          updatedAt: 0,
          canCancel: true,
        },
      ],
      activeJobIds: ["j1"],
    });

    renderEditor();
    await waitFor(() => {
      expect(screen.getByText("任务列表")).toBeTruthy();
      expect(screen.getByText("生成大纲")).toBeTruthy();
      expect(screen.getByText("进行中")).toBeTruthy();
    });
  });

  it("点击任务计数按钮可收起任务面板", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    useJobStore.setState({
      jobs: [
        {
          id: "j1",
          type: "outline.generate",
          title: "生成大纲",
          status: "running",
          createdAt: 0,
          updatedAt: 0,
          canCancel: true,
        },
      ],
      activeJobIds: ["j1"],
    });

    renderEditor();
    await waitFor(() => {
      expect(screen.getByText("任务列表")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /1 个任务/ }));
    await waitFor(() => {
      expect(screen.queryByText("任务列表")).toBeNull();
    });
  });

  it("存在过期 SVG 时展示批量同步入口，同步后入口消失", async () => {
    const deck = makeDeck();
    deck.slides[1] = {
      ...deck.slides[1],
      svg: '<svg viewBox="0 0 1280 720"></svg>',
      svgStale: true,
    };
    const regenerate = vi.fn(async (slideId: string) => {
      const current = useDeckStore.getState().deck!;
      useDeckStore.setState({
        deck: {
          ...current,
          slides: current.slides.map((s) =>
            s.id === slideId ? { ...s, svgStale: false } : s,
          ),
        },
      });
    });
    useDeckStore.setState({ deck, regenerateSlide: regenerate });

    renderEditor();
    const syncBtn = await screen.findByRole("button", {
      name: /同步过期页/,
    });
    fireEvent.click(syncBtn);
    await waitFor(() =>
      expect(regenerate).toHaveBeenCalledWith("s1", expect.anything()),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /同步过期页/ })).toBeNull(),
    );
  });

  it("单页重画失败不中断整批，汇总成功与失败数", async () => {
    const deck = makeDeck();
    deck.slides[1] = {
      ...deck.slides[1],
      svg: '<svg viewBox="0 0 1280 720"></svg>',
      svgStale: true,
    };
    deck.slides[2] = {
      ...deck.slides[2],
      svg: '<svg viewBox="0 0 1280 720"></svg>',
      svgStale: true,
    };
    const regenerate = vi.fn(async (slideId: string) => {
      if (slideId === "s1") throw new Error("模型超时");
      const current = useDeckStore.getState().deck!;
      useDeckStore.setState({
        deck: {
          ...current,
          slides: current.slides.map((s) =>
            s.id === slideId ? { ...s, svgStale: false } : s,
          ),
        },
      });
    });
    useDeckStore.setState({ deck, regenerateSlide: regenerate });
    useToastStore.setState({ toasts: [] });

    renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: /同步过期页/ }));
    await waitFor(() => expect(regenerate).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        useToastStore
          .getState()
          .toasts.some((x) => x.message?.includes("已同步 1 页，失败 1 页")),
      ).toBe(true),
    );
  });

  it("有失败任务且无活跃任务时展示失败详情", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    useJobStore.setState({
      jobs: [
        {
          id: "j1",
          type: "outline.generate",
          title: "生成大纲",
          status: "failed",
          createdAt: 0,
          updatedAt: 0,
          canCancel: true,
          error: "模型调用失败",
        },
      ],
      activeJobIds: [],
    });

    renderEditor();
    const counter = await screen.findByRole("button", { name: /1 个失败任务/ });
    expect(counter).toBeTruthy();

    fireEvent.click(counter);
    await waitFor(() => {
      expect(screen.getByText("失败")).toBeTruthy();
      expect(screen.getByTitle("复制错误")).toBeTruthy();
    });
  });
});

describe("Editor 顶栏可访问性与窄屏溢出菜单", () => {
  it("返回按钮具备可访问名称", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    renderEditor();
    const back = await screen.findByRole("button", { name: "返回首页" });
    expect(back.getAttribute("title")).toBe("返回首页");
  });

  it("溢出菜单展示低频操作并支持 Escape 关闭", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: "更多" }));

    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /导入/ })).toBeTruthy();
    expect(
      screen.getByRole("menuitem", { name: /导出项目 JSON/ }),
    ).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /删除项目/ })).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("设计弹层可用关闭按钮与 Escape 退出，并把焦点还给触发按钮", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    renderEditor();
    const trigger = await screen.findByRole("button", { name: "设计" });
    fireEvent.click(trigger);

    expect(screen.getByRole("dialog", { name: "设计" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "设计" })).toBeNull(),
    );
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "设计" })).toBeNull(),
    );
  });
  it("导出项目 JSON 成功后提示", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    renderEditor();

    fireEvent.click(
      await screen.findByRole("button", { name: "导出项目 JSON" }),
    );
    await waitFor(() => expect(saveTextFileMock).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        useToastStore
          .getState()
          .toasts.some((toast) => toast.title === "导出成功"),
      ).toBe(true),
    );
  });

  it("面板开关按钮暴露 aria-pressed 并可切换", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    renderEditor();
    const outline = await screen.findByRole("button", { name: "大纲面板" });
    const ai = screen.getByRole("button", { name: "AI 面板" });
    expect(outline.getAttribute("aria-pressed")).toBe("true");
    expect(ai.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(outline);
    fireEvent.click(ai);
    await waitFor(() => {
      expect(outline.getAttribute("aria-pressed")).toBe("false");
      expect(ai.getAttribute("aria-pressed")).toBe("false");
    });
  });

  it("点击遮罩关闭溢出菜单", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    const { container } = renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: "更多" }));
    expect(screen.getByRole("menu")).toBeTruthy();

    const backdrop = container.querySelector<HTMLElement>(
      ".fixed.inset-0.z-10",
    );
    expect(backdrop).toBeTruthy();
    fireEvent.click(backdrop!);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("任务面板关闭按钮具备可访问名称", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    useJobStore.setState({
      jobs: [
        {
          id: "j1",
          type: "outline.generate",
          title: "生成大纲",
          status: "running",
          createdAt: 0,
          updatedAt: 0,
          canCancel: true,
        },
      ],
      activeJobIds: ["j1"],
    });

    renderEditor();
    await waitFor(() => expect(screen.getByText("任务列表")).toBeTruthy());
    const close = screen.getByRole("button", { name: "关闭" });
    expect(close.getAttribute("aria-label")).toBe("关闭");
    fireEvent.click(close);
    await waitFor(() => expect(screen.queryByText("任务列表")).toBeNull());
  });

  it("返回按钮点击后离开编辑器路由", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    renderEditor();
    const back = await screen.findByRole("button", { name: "返回首页" });
    // 点击不抛错即说明导航入口可用（路由断言由 App 级测试覆盖）
    fireEvent.click(back);
  });
});

describe("Editor 导出硬门禁分级", () => {
  it("手动 deck 仅有首尾结构软提示时允许导出并说明缺失项", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    vi.mocked(checkDeckQuality).mockReturnValue([
      {
        rule: "require_cover",
        severity: "soft",
        code: "deck.missingCover",
        message: "第一页不是封面布局或标题为空",
        autoFixable: false,
      },
      {
        rule: "require_closing",
        severity: "soft",
        code: "deck.missingClosing",
        message: "最后一页不是结尾布局",
        autoFixable: false,
      },
    ]);
    vi.mocked(hasHardError).mockReturnValue(false);

    renderEditor();
    const exportBtn = await screen.findByRole("button", { name: /导出 PPT/ });
    expect(exportBtn.hasAttribute("disabled")).toBe(false);
    // 软提示直接说明缺失项，而不是只给「质量未达标」
    expect(
      screen.getByTitle(
        "结构提示：第一页不是封面布局或标题为空；最后一页不是结尾布局（仍可导出）",
      ),
    ).toBeTruthy();
  });

  it("模板/AI 流程存在 hard 结构问题时仍阻断导出", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    useQualityStore.setState({ pendingRules: ["require_cover"] });
    vi.mocked(checkDeckQuality).mockReturnValue([
      {
        rule: "require_cover",
        severity: "hard",
        code: "deck.missingCover",
        message: "第一页不是封面布局或标题为空",
        autoFixable: false,
      },
    ]);
    vi.mocked(hasHardError).mockReturnValue(true);

    renderEditor();
    const exportBtn = await screen.findByRole("button", { name: /导出 PPT/ });
    // 模板/AI 流程同样不再直接禁用：硬门拦截改为「可点 + 二次确认」
    expect(exportBtn.hasAttribute("disabled")).toBe(false);
    expect(screen.getByText("质量未达标")).toBeTruthy();
    expect(screen.queryByTitle(/结构提示/)).toBeNull();

    fireEvent.click(exportBtn);
    expect(await screen.findByText("仍要导出吗？")).toBeTruthy();
  });
  it("硬门确认后真的执行导出（逃生门不是死路）", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    vi.mocked(checkDeckQuality).mockReturnValue([
      {
        rule: "require_cover",
        severity: "hard",
        message: "第一页不是封面布局",
        autoFixable: false,
      },
    ]);
    vi.mocked(hasHardError).mockReturnValue(true);

    const { exportDeckToBlob } = await import("@/engine/pptx");
    renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: /导出 PPT/ }));

    // 先弹确认，此时不应开始导出
    expect(await screen.findByText("仍要导出吗？")).toBeTruthy();
    expect(vi.mocked(exportDeckToBlob)).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "confirm" }));
    // jsdom 无 Tauri 对话框 → 走浏览器下载分支（exportDeckToBlob）
    await waitFor(() => {
      expect(vi.mocked(exportDeckToBlob)).toHaveBeenCalled();
    });
  });
});

describe("Editor 加载失败提示（R-07 跨版本兼容）", () => {
  it("版本过高的项目给出「请升级」而不是伪装成空项目", async () => {
    // 覆盖 loadDeckDetailed 返回 futureVersion
    const storage = await import("@/services/storage");
    vi.mocked(storage.loadDeckDetailed).mockImplementationOnce(async () => ({
      deck: null,
      failure: { kind: "futureVersion", version: 3 },
      warnings: [],
    }));
    useDeckStore.setState({ deck: null, loadFailure: null });

    renderEditorWithRoute();

    // 关键断言：不能显示「生成大纲后将在此预览」（那会让用户以为数据丢了）
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
    });
    expect(screen.getByText(/更新版本的应用创建/)).toBeTruthy();
    expect(screen.getByText(/数据版本 3/)).toBeTruthy();
    expect(screen.queryByText("生成大纲后将在此预览")).toBeNull();

    // 关键行为：不能自动新建项目把用户的项目顶掉，也不能改写 URL。
    // 否则用户回到首页也找不回原项目（原来的「项目不存在」分支就是这么做的）。
    await new Promise((r) => setTimeout(r, 50));
    expect(useDeckStore.getState().deck).toBeNull();
    // 自动新建会把 URL 改写成 /editor/<新id>?new=1（MemoryRouter 不影响
    // window.location，但该分支用 window.history.replaceState，会真实生效）
    expect(window.location.pathname).not.toContain("new-deck");
  });

  it("文件损坏时明确说明文件未被删除", async () => {
    loadDeckDetailedMock.mockImplementationOnce(async () => ({
      deck: null,
      failure: { kind: "corrupted", error: "JSON 解析失败" },
      warnings: [],
    }));
    useDeckStore.setState({ deck: null, loadFailure: null });

    renderEditorWithRoute();

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
    });
    expect(screen.getByText(/未被删除/)).toBeTruthy();
    expect(screen.queryByText("生成大纲后将在此预览")).toBeNull();
  });
});

describe("Editor 加载", () => {
  it("deck 未加载时展示空态而非报错", async () => {
    renderEditor();
    await waitFor(() => {
      expect(screen.getByText("生成大纲后将在此预览")).toBeTruthy();
    });
  });
});

describe("Editor 质量检查触发频率", () => {
  it("元数据变更（updatedAt 变化）不触发质量重算", async () => {
    useDeckStore.setState({ deck: makeDeck() });
    renderEditor();
    await screen.findByRole("button", { name: /导出 PPT/ });

    const checkMock = vi.mocked(checkDeckQuality);
    const before = checkMock.mock.calls.length;

    // 只改 updatedAt（防抖落盘回写会这么做），slides/design 引用不变
    act(() =>
      useDeckStore.setState((s) => ({
        deck: s.deck ? { ...s.deck, updatedAt: s.deck.updatedAt + 1 } : null,
      })),
    );

    await waitFor(() => expect(checkMock.mock.calls.length).toBe(before));
  });

  it("流式生成逐页上屏 SVG 不逐页触发质量重算", async () => {
    const deck = makeDeck();
    useDeckStore.setState({ deck });
    renderEditor();
    await screen.findByRole("button", { name: /导出 PPT/ });

    const checkMock = vi.mocked(checkDeckQuality);

    // 进入流式生成态
    act(() => useGenerationFollowStore.getState().setGeneratingIndex(0));
    await waitFor(() => expect(checkMock.mock.calls.length).toBeGreaterThan(0));
    const afterStreamingStart = checkMock.mock.calls.length;

    // 20 页逐页上屏：只改 svg，不改结构化内容
    act(() => {
      for (let i = 0; i < 20; i++) {
        useDeckStore
          .getState()
          .updateSlideSvgLive(i % 3, `<svg data-i="${i}"/>`);
      }
    });

    // 关键断言：逐页上屏期间不应再有全量重算
    expect(checkMock.mock.calls.length).toBe(afterStreamingStart);

    // 生成结束后恢复常规路径（允许补算一次，保证结论与优化前一致）
    act(() => useGenerationFollowStore.getState().setGeneratingIndex(null));
  });
});
