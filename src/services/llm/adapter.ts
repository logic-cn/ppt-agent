import type { ChatRequest, ChatResponse } from "@/types/llm";
import type { LLMProviderConfig } from "@/types/llm";
import { isLocalProviderConfig } from "@/types/llm";
import { httpRequest } from "@/services/http-client";
import { t } from "@/services/i18n";
import { LocalLlmProvider } from "./local-provider";
import type { FailureKind } from "@/services/recovery";

/** 标记不可重试的业务错误（如 4xx 鉴权/参数错误），传输层重试循环会直接抛出 */
class NonRetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NonRetryableError";
  }
}

/** OpenAI 兼容响应里 message 字段的宽松视图（含推理模型的 reasoning_content） */
interface CompatMessage {
  content?: unknown;
  reasoning_content?: unknown;
}

/** 从兼容响应提取文本内容；content 缺失时回退推理模型的 reasoning_content */
function extractMessageText(message: CompatMessage | undefined): string {
  const content = typeof message?.content === "string" ? message.content : "";
  if (content.trim()) return content;
  const reasoning = message?.reasoning_content;
  return typeof reasoning === "string" ? reasoning : "";
}

/**
 * 校验 finish_reason：length 表示输出被 max_tokens 截断。
 * 截断的 JSON/SVG 下游必然解析失败且报错误导用户，这里直接给出可行动的错误。
 */
function assertNotTruncated(finishReason: unknown, model: string): void {
  if (finishReason === "length") {
    throw new NonRetryableError(t("llm.truncated", { model }));
  }
}

/**
 * OpenAI 兼容协议的 Provider 适配器。
 * 基于 fetch，支持 Tauri 环境下通过 Rust proxy 绕过 CORS。
 */
export class OpenAICompatProvider {
  private config: LLMProviderConfig;

  constructor(config: LLMProviderConfig) {
    this.config = config;
  }

  async chat(
    req: ChatRequest,
    _kind: FailureKind = "outline",
  ): Promise<ChatResponse> {
    const body: Record<string, unknown> = {
      model: req.model,
      messages: req.messages,
      temperature: req.temperature ?? 0.7,
    };

    if (req.maxTokens !== undefined) body.max_tokens = req.maxTokens;
    if (req.topP !== undefined) body.top_p = req.topP;

    // 未显式指定时给一个较大的默认上限，避免单页 SVG 因 token 耗尽被截断
    // （deepseek-v4-flash 等模型默认上限较小，容易 finish_reason=length）
    if (body.max_tokens === undefined) body.max_tokens = 8000;

    if (req.responseFormat === "json") {
      body.response_format = { type: "json_object" };
    }

    let lastError: Error | null = null;

    // 传输层瞬态错误（连接失败 / 5xx / 超时）自动重试，不消耗业务重试预算。
    // sensenova 等代理层偶发抖动会被这里吸收，避免单次网络失败即整体失败。
    const MAX_TRANSPORT_RETRY = 4;
    for (let transport = 0; transport <= MAX_TRANSPORT_RETRY; transport++) {
      if (transport > 0) {
        const delay = Math.min(1000 * 2 ** transport, 8000);
        await new Promise((r) => setTimeout(r, delay));
      }
      try {
        const res = await httpRequest(
          `${this.config.baseUrl}/chat/completions`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${this.config.apiKey}`,
            },
            body: JSON.stringify(body),
            signal: req.signal,
          },
        );

        if (!res.ok) {
          const err = await res.text().catch(() => "未知错误");
          // 4xx（鉴权/参数错误）属于业务错误，标记后直接抛出，不应重试
          if (res.status >= 400 && res.status < 500) {
            throw new NonRetryableError(
              t("llm.requestFailed", { status: res.status, detail: err }),
            );
          }
          // 5xx 等服务端瞬态错误，进入下一轮传输层重试
          lastError = new Error(
            t("llm.requestFailed", { status: res.status, detail: err }),
          );
          continue;
        }

        const data = await res.json();
        assertNotTruncated(data.choices?.[0]?.finish_reason, req.model);
        const content = extractMessageText(data.choices?.[0]?.message);
        return {
          content,
          usage: {
            promptTokens: data.usage?.prompt_tokens,
            completionTokens: data.usage?.completion_tokens,
          },
        };
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") throw e;
        if (e instanceof NonRetryableError) throw e;
        lastError = e instanceof Error ? e : new Error(String(e));
        // 传输层错误（含网络/连接/超时）继续重试
        continue;
      }
    }
    throw lastError ?? new Error(t("llm.retryFailed"));
  }

  async *chatStream(req: ChatRequest): AsyncIterable<string> {
    const body: Record<string, unknown> = {
      model: req.model,
      messages: req.messages,
      temperature: req.temperature ?? 0.7,
      stream: true,
    };

    if (req.responseFormat === "json") {
      body.response_format = { type: "json_object" };
    }

    if (isTauri()) {
      // Tauri 环境：走 Rust proxy，不支持流式，退化为非流式
      // 传输层瞬态错误自动重试，避免代理层偶发抖动导致单次失败即整体失败
      const MAX_TRANSPORT_RETRY = 4;
      let lastError: Error | null = null;
      for (let transport = 0; transport <= MAX_TRANSPORT_RETRY; transport++) {
        if (transport > 0) {
          const delay = Math.min(1000 * 2 ** transport, 8000);
          await new Promise((r) => setTimeout(r, delay));
        }
        try {
          const res = await httpRequest(
            `${this.config.baseUrl}/chat/completions`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${this.config.apiKey}`,
              },
              body: JSON.stringify({ ...body, stream: false }),
              signal: req.signal,
            },
          );

          if (!res.ok) {
            const err = await res.text().catch(() => "未知错误");
            // 4xx 业务错误直接抛出，不重试
            if (res.status >= 400 && res.status < 500) {
              throw new NonRetryableError(
                `LLM 流式调用失败 (${res.status}): ${err}`,
              );
            }
            lastError = new Error(
              t("llm.streamFailed", { status: res.status, detail: err }),
            );
            continue;
          }

          const data = await res.json();
          assertNotTruncated(data.choices?.[0]?.finish_reason, req.model);
          const content = extractMessageText(data.choices?.[0]?.message);
          if (content) yield content;
          return;
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") throw e;
          if (e instanceof NonRetryableError) throw e;
          lastError = e instanceof Error ? e : new Error(String(e));
          continue;
        }
      }
      throw lastError ?? new Error(t("llm.streamRetryFailed"));
    }

    // 浏览器环境：用原生 fetch 流式，带 120s 超时，带传输层重试
    // 已取消的信号直接短路：与 http-client.ts 的 tauriFetch 同口径，
    // 连一次网络往返都不发（重试循环里再判会被退避拖住）。
    if (req.signal?.aborted) {
      throw new DOMException("The operation was aborted", "AbortError");
    }
    const MAX_TRANSPORT_RETRY = 4;
    let lastError: Error | null = null;
    for (let transport = 0; transport <= MAX_TRANSPORT_RETRY; transport++) {
      if (transport > 0) {
        const delay = Math.min(1000 * 2 ** transport, 8000);
        await new Promise((r) => setTimeout(r, delay));
      }
      // 取消/超时的接线放在 try 之前，让 finally 能统一清理；
      // 否则监听器与 timer 只依赖「正常走完」路径，异常路径上必然泄漏。
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 120_000);
      // 外部取消信号 → 内部 controller。监听器必须成对移除：req.signal 是 deck 级
      // 长生命周期对象，每页 × 每次重试都挂一个不移除的监听器，用户点「取消」时
      // req.signal.abort() 要同步遍历上百个回调，取消本身出现可见卡顿。
      // once:true 只在 abort 触发时自动移除，正常完成路径不会移除，故 finally 再显式删一次。
      const onExternalAbort = () => controller.abort();
      if (req.signal) {
        // 已取消的信号不应再发请求（与 http-client.ts 的 tauriFetch 同口径）
        if (req.signal.aborted) controller.abort();
        else
          req.signal.addEventListener("abort", onExternalAbort, { once: true });
      }
      // 超时只覆盖到「响应头到达」：流式正文可能远超 120s（单页上限 16000 token），
      // 不能把整段流式读取塞进同一个超时预算。clearAttempt 幂等，供提前成功与 finally 共用。
      let timeoutCleared = false;
      const clearAttempt = () => {
        if (timeoutCleared) return;
        timeoutCleared = true;
        clearTimeout(timeoutId);
      };
      try {
        const res = await fetch(`${this.config.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.config.apiKey}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        // 响应头已到达：超时使命完成，流式读取期间不再受 120s 约束
        clearAttempt();

        if (!res.ok) {
          const err = await res.text().catch(() => "未知错误");
          if (res.status >= 400 && res.status < 500) {
            throw new NonRetryableError(
              t("llm.streamFailed", { status: res.status, detail: err }),
            );
          }
          lastError = new Error(
            t("llm.streamFailed", { status: res.status, detail: err }),
          );
          continue;
        }

        const reader = res.body?.getReader();
        if (!reader) return;

        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.startsWith("data")) continue;
            const raw = line.startsWith("data: ")
              ? line.slice(6)
              : line.slice(5);
            const payload = raw.trim();
            if (payload === "[DONE]") return;
            try {
              const parsed = JSON.parse(payload);
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) yield delta;
            } catch {
              // skip
            }
          }
        }
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") throw e;
        if (e instanceof NonRetryableError) throw e;
        lastError = e instanceof Error ? e : new Error(String(e));
        continue;
      } finally {
        // 双保险：once 只在 abort 触发时移除监听器，正常完成/抛错路径都必须显式删，
        // 否则监听器留在 deck 级 signal 上跨页跨重试累积。timer 同理由此兜住。
        clearAttempt();
        req.signal?.removeEventListener("abort", onExternalAbort);
      }
    }
    throw lastError ?? new Error(t("llm.streamRetryFailed"));
  }
}

interface ChatProvider {
  chat(req: ChatRequest, kind?: FailureKind): Promise<ChatResponse>;
  chatStream(req: ChatRequest): AsyncIterable<string>;
}

/**
 * 根据 provider 配置创建对应的适配器实例。
 */
export async function createProviderAsync(
  config: LLMProviderConfig,
): Promise<ChatProvider> {
  if (isLocalProviderConfig(config)) {
    return new LocalLlmProvider(config);
  }
  if (!config.apiKey) {
    throw new Error(t("llm.noApiKey", { label: config.label }));
  }
  return new OpenAICompatProvider(config);
}

export type { ChatProvider };

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}
