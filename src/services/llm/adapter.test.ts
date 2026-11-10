import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { OpenAICompatProvider } from "./adapter";
import type { LLMProviderConfig, ChatRequest } from "@/types/llm";

const baseConfig: LLMProviderConfig = {
  id: "custom",
  label: "自定义",
  baseUrl: "https://token.sensenova.cn/v1",
  model: "deepseek-v4-flash",
  apiKey: "test-key",
  enabled: true,
};

let originalFetch: typeof globalThis.fetch;

beforeEach(() => {
  vi.stubGlobal("window", {});
  originalFetch = globalThis.fetch;
  // 消除重试退避等待，加速测试
  vi.stubGlobal("setTimeout", (fn: () => void) => fn() as unknown);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
});

function makeReq(over: Partial<ChatRequest> = {}): ChatRequest {
  return {
    model: "deepseek-v4-flash",
    messages: [{ role: "user", content: "hi" }],
    ...over,
  };
}

function okResponse(content: string): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 1, completion_tokens: 2 },
    }),
  } as unknown as Response;
}

function errResponse(status: number, text: string): Response {
  return {
    ok: false,
    status,
    text: async () => text,
  } as unknown as Response;
}

describe("OpenAICompatProvider.chat 传输层重试", () => {
  it("网络瞬态错误（连接失败）重试后成功，不抛错", async () => {
    const fetchMock = vi.fn();
    fetchMock
      .mockRejectedValueOnce(new Error("fail1"))
      .mockRejectedValueOnce(new Error("fail2"))
      .mockRejectedValueOnce(new Error("fail3"))
      .mockRejectedValueOnce(new Error("fail4"))
      .mockResolvedValueOnce(okResponse("<svg>ok</svg>"));
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const p = new OpenAICompatProvider(baseConfig);
    const res = await p.chat(makeReq());
    expect(res.content).toBe("<svg>ok</svg>");
    expect(fetchMock.mock.calls.length).toBe(5);
  }, 20000);

  it("4xx 业务错误直接抛出，不重试", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(errResponse(401, "Unauthorized"));
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const p = new OpenAICompatProvider(baseConfig);
    await expect(p.chat(makeReq())).rejects.toThrow("401");
    expect(fetchMock.mock.calls.length).toBe(1);
  });

  it("5xx 服务端错误重试后成功", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(errResponse(503, "Service Unavailable"))
      .mockResolvedValueOnce(errResponse(503, "Service Unavailable"))
      .mockResolvedValueOnce(okResponse("done"));
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const p = new OpenAICompatProvider(baseConfig);
    const res = await p.chat(makeReq());
    expect(res.content).toBe("done");
    expect(fetchMock.mock.calls.length).toBe(3);
  });
});

describe("OpenAICompatProvider.chat 截断检测与推理模型兜底", () => {
  it("finish_reason=length 时抛出可行动的截断错误（不静默返回坏 JSON）", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          { message: { content: '{"partial":' }, finish_reason: "length" },
        ],
      }),
    } as unknown as Response);
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const p = new OpenAICompatProvider(baseConfig);
    await expect(p.chat(makeReq({ responseFormat: "json" }))).rejects.toThrow(
      /截断|finish_reason=length/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("content 为空时回退读取 reasoning_content（推理模型）", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: "",
              reasoning_content: "推理结论：答案为 42",
            },
            finish_reason: "stop",
          },
        ],
      }),
    } as unknown as Response);
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const p = new OpenAICompatProvider(baseConfig);
    const res = await p.chat(makeReq());
    expect(res.content).toBe("推理结论：答案为 42");
  });

  it("content 正常时不使用 reasoning_content", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: "最终答案",
              reasoning_content: "推理过程……",
            },
            finish_reason: "stop",
          },
        ],
      }),
    } as unknown as Response);
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const p = new OpenAICompatProvider(baseConfig);
    const res = await p.chat(makeReq());
    expect(res.content).toBe("最终答案");
  });
});

/**
 * P1-AbortSignal 监听器泄漏（审查报告 #5）。
 *
 * 旧实现在重试循环里每轮都 `req.signal.addEventListener("abort", ...)`，
 * 既无 remove 也无 once；`clearTimeout` 又在 fetch 之后，fetch 抛错时走不到。
 * `req.signal` 是 deck 级长生命周期对象，N 页 × 5 次重试会把上百个监听器
 * 挂到同一个 signal 上，用户点「取消」时 abort() 要同步遍历全部 → 可见卡顿。
 *
 * 这些用例不依赖内部实现细节，只断言「用完之后 signal 上没有残留监听器」。
 */
describe("取消信号监听器不得泄漏（#5）", () => {
  /**
   * 统计 signal 上「加了还没删」的 abort 监听器。
   *
   * 不用 AbortSignal.listenerCount（那是 Node 的，浏览器/jsdom 没有），
   * 而是包一层 add/remove 记账：只依赖 Web 标准 API，且能精确断言
   * 「加了几次、删了几次、净剩几个」。
   */
  function trackAbortListeners(signal: AbortSignal): {
    /** 当前净残留的 abort 监听器数量 */
    pending: () => number;
    /** 累计 add 次数（用于确认测试真的触发了接线） */
    added: () => number;
  } {
    let addCount = 0;
    let removeCount = 0;
    const add = signal.addEventListener.bind(signal);
    const remove = signal.removeEventListener.bind(signal);
    vi.spyOn(signal, "addEventListener").mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject, opts?) => {
        if (type === "abort") addCount++;
        add(type, listener, opts);
      },
    );
    vi.spyOn(signal, "removeEventListener").mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject, opts?) => {
        if (type === "abort") removeCount++;
        remove(type, listener, opts);
      },
    );
    return {
      pending: () => Math.max(0, addCount - removeCount),
      added: () => addCount,
    };
  }

  it("chat 成功路径：不残留 abort 监听器", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse("ok"));
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const controller = new AbortController();
    const track = trackAbortListeners(controller.signal);
    const p = new OpenAICompatProvider(baseConfig);
    await p.chat(makeReq({ signal: controller.signal }));

    // chat 非流式在浏览器下直接把 signal 交给 fetch（由运行时托管），
    // 本应用不自行接线；断言 0 残留是防回归：日后若有人在这里手写
    // addEventListener 而忘了 remove，这条会立刻红。
    expect(track.pending()).toBe(0);
  });

  it("chat 多轮重试后成功：监听器不随重试次数累积", async () => {
    const fetchMock = vi.fn();
    fetchMock
      .mockRejectedValueOnce(new Error("fail1"))
      .mockRejectedValueOnce(new Error("fail2"))
      .mockResolvedValueOnce(okResponse("ok"));
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const controller = new AbortController();
    const track = trackAbortListeners(controller.signal);
    const p = new OpenAICompatProvider(baseConfig);
    await p.chat(makeReq({ signal: controller.signal }));

    expect(fetchMock.mock.calls.length).toBe(3);
    // 旧实现这里是 3（每轮挂一个不移除）；修复后应为 0
    expect(track.pending()).toBe(0);
  }, 20000);

  it("chat 全部重试失败抛错时：监听器同样被清理（异常路径）", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("always fail"));
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const controller = new AbortController();
    const track = trackAbortListeners(controller.signal);
    const p = new OpenAICompatProvider(baseConfig);
    await expect(
      p.chat(makeReq({ signal: controller.signal })),
    ).rejects.toThrow(/always fail/);

    expect(fetchMock.mock.calls.length).toBe(5);
    // 异常路径是旧实现泄漏最严重的地方：5 轮 × 1 个
    expect(track.pending()).toBe(0);
  }, 20000);

  it("chat 4xx 直接抛出时：监听器被清理", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(errResponse(401, "Unauthorized"));
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

    const controller = new AbortController();
    const track = trackAbortListeners(controller.signal);
    const p = new OpenAICompatProvider(baseConfig);
    await expect(
      p.chat(makeReq({ signal: controller.signal })),
    ).rejects.toThrow("401");

    expect(track.pending()).toBe(0);
  });

  it("chatStream 浏览器分支：流读完后不残留监听器", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        streamResponse(['data: {"choices":[{"delta":{"content":"hi"}}]}\n']),
      );
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
    vi.stubGlobal("window", {}); // 非 Tauri → 走浏览器分支

    const controller = new AbortController();
    const track = trackAbortListeners(controller.signal);
    const p = new OpenAICompatProvider(baseConfig);
    const chunks: string[] = [];
    for await (const c of p.chatStream(
      makeReq({ signal: controller.signal }),
    )) {
      chunks.push(c);
    }

    expect(chunks.join("")).toBe("hi");
    expect(track.pending()).toBe(0);
  }, 20000);

  it("chatStream 浏览器分支：fetch 抛错经重试后仍不累积监听器", async () => {
    const fetchMock = vi.fn();
    fetchMock
      .mockRejectedValueOnce(new Error("boom1"))
      .mockRejectedValueOnce(new Error("boom2"))
      .mockResolvedValueOnce(
        streamResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n']),
      );
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
    vi.stubGlobal("window", {});

    const controller = new AbortController();
    const track = trackAbortListeners(controller.signal);
    const p = new OpenAICompatProvider(baseConfig);
    const chunks: string[] = [];
    for await (const c of p.chatStream(
      makeReq({ signal: controller.signal }),
    )) {
      chunks.push(c);
    }

    expect(chunks.join("")).toBe("ok");
    expect(fetchMock.mock.calls.length).toBe(3);
    // 3 轮各挂 1 个 → 旧实现残留 3，修复后 0
    expect(track.pending()).toBe(0);
  }, 20000);

  it("chatStream 浏览器分支：收到 [DONE] 提前 return 也不残留监听器", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        streamResponse([
          'data: {"choices":[{"delta":{"content":"a"}}]}\n',
          "data: [DONE]\n",
        ]),
      );
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
    vi.stubGlobal("window", {});

    const controller = new AbortController();
    const track = trackAbortListeners(controller.signal);
    const p = new OpenAICompatProvider(baseConfig);
    const chunks: string[] = [];
    for await (const c of p.chatStream(
      makeReq({ signal: controller.signal }),
    )) {
      chunks.push(c);
    }

    // 早退路径（try 内 return）同样必须走 finally 清理
    expect(chunks.join("")).toBe("a");
    expect(track.pending()).toBe(0);
  }, 20000);

  it("已 abort 的信号不再发起请求（避免无谓网络往返）", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse("should not run"));
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
    vi.stubGlobal("window", {});

    const controller = new AbortController();
    controller.abort();
    const p = new OpenAICompatProvider(baseConfig);

    // 异步生成器不是 Promise：抛出发生在首次 next() 上
    const iter = p.chatStream(
      makeReq({ signal: controller.signal }),
    ) as AsyncGenerator<string>;
    await expect(iter.next()).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  }, 20000);
});

/** 构造一个可流式读取的 SSE Response */
function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  let i = 0;
  return {
    ok: true,
    status: 200,
    body: {
      getReader: () => ({
        read: async () =>
          i < chunks.length
            ? { done: false, value: encoder.encode(chunks[i++]) }
            : { done: true, value: undefined },
      }),
    },
  } as unknown as Response;
}
