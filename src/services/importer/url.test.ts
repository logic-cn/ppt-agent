import { describe, it, expect, vi, beforeEach } from "vitest";
import { assertPublicHttpUrl } from "./url";

describe("assertPublicHttpUrl（SSRF 黑名单）", () => {
  it.each([
    "http://localhost:3000/x",
    "http://sub.localhost/x",
    "http://127.0.0.1/x",
    "http://127.0.0.2/x",
    "http://0x7f000001/x",
    "http://2130706433/x",
    "http://0177.0.0.1/x",
    "http://10.1.2.3/x",
    "http://172.16.0.1/x",
    "http://172.31.255.255/x",
    "http://192.168.1.1/x",
    "http://169.254.169.254/latest/meta-data",
    "http://100.64.0.1/x",
    "http://0.0.0.0/x",
    "http://[::1]/x",
    "http://[::ffff:127.0.0.1]/x",
    "http://[fe80::1]/x",
    "http://[fd00::1]/x",
    "http://host.internal/x",
    "http://host.local/x",
    "file:///etc/passwd",
    "ftp://example.com/x",
  ])("拒绝内网/保留/非法地址 %s", (url) => {
    expect(() => assertPublicHttpUrl(url)).toThrow();
  });

  it.each([
    "https://example.com/article",
    "http://8.8.8.8/x",
    "https://172.32.0.1/x", // 172.16-31 之外是公网
    "http://100.128.0.1/x", // CGNAT 之外是公网
    "https://docs.example.com/a/b?q=1",
  ])("放行公网地址 %s", (url) => {
    expect(() => assertPublicHttpUrl(url)).not.toThrow();
  });
});

/**
 * importUrl 的逐跳重定向校验（T-5）。
 *
 * assertPublicHttpUrl 单点函数解得很好，但真正决定 SSRF 是否被挡住的
 * 是 importUrl 里把「每一跳都重新校验」串起来的循环——此前零覆盖。
 * 攻击面：公网 URL 302 到内网（169.254.169.254 元数据、127.0.0.1 管理口）。
 *
 * 说明：逐跳校验只在 Tauri 环境启用（浏览器 fetch 的 redirect:manual 返回
 * opaque response 读不到 Location），因此这里 mock isTauriEnv 为 true。
 */
describe("importUrl 逐跳重定向校验（SSRF）", () => {
  const MAX_HOPS = 5; // 与 url.ts 的 MAX_REDIRECT_HOPS 一致

  function redirect(status: number, location?: string): Response {
    return {
      ok: false,
      status,
      headers: {
        get: (name: string) =>
          name.toLowerCase() === "location" ? (location ?? null) : null,
      },
      text: async () => "",
    } as unknown as Response;
  }

  function okHtml(): Response {
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => "<html><body><p>正文</p></body></html>",
    } as unknown as Response;
  }

  beforeEach(() => {
    vi.resetModules();
    vi.doUnmock("@/services/http-client");
  });

  async function setup(fetchImpl: (url: string) => Promise<Response>) {
    const calls: string[] = [];
    const opts: { followRedirects?: boolean }[] = [];
    vi.doMock("@/services/http-client", () => ({
      isTauriEnv: () => true,
      httpRequest: async (
        url: string,
        o?: { followRedirects?: boolean },
      ): Promise<Response> => {
        calls.push(url);
        opts.push(o ?? {});
        return fetchImpl(url);
      },
    }));
    const { importUrl } = await import("./url");
    return { importUrl, calls, opts };
  }

  it("首跳直接指向内网 → 拒绝，且不发任何请求", async () => {
    const { importUrl, calls } = await setup(async () => okHtml());
    await expect(importUrl("http://127.0.0.1/x")).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it("公网 302 到内网（云元数据）→ 逐跳校验拒绝，且不请求内网地址", async () => {
    const { importUrl, calls } = await setup(async (url) =>
      url.includes("evil.example.com")
        ? redirect(302, "http://169.254.169.254/latest/meta-data")
        : okHtml(),
    );

    await expect(importUrl("http://evil.example.com/a")).rejects.toThrow();

    // 只请求了公网那一跳；内网目标在「发出请求前」就被拦下
    expect(calls).toEqual(["http://evil.example.com/a"]);
    expect(calls.some((c) => c.includes("169.254.169.254"))).toBe(false);
  });

  it("公网 302 到另一个公网 → 跟随并返回内容", async () => {
    const { importUrl, calls, opts } = await setup(async (url) =>
      url.includes("first.example.com")
        ? redirect(301, "https://second.example.com/b")
        : okHtml(),
    );

    const result = await importUrl("http://first.example.com/a");

    expect(calls).toEqual([
      "http://first.example.com/a",
      "https://second.example.com/b",
    ]);
    // 必须关闭自动跟随，否则 Location 读不到、逐跳校验形同虚设
    expect(opts.every((o) => o.followRedirects === false)).toBe(true);
    expect(result.text).toContain("正文");
  });

  it("相对 Location（/next）以当前 URL 为基解析，不被拼到根域", async () => {
    const { importUrl, calls } = await setup(async (url) => {
      if (url === "https://a.example.com/dir/page") {
        return redirect(302, "/next");
      }
      return okHtml();
    });

    await importUrl("https://a.example.com/dir/page");

    // /next 应解析为 https://a.example.com/next（而不是 /dir/next 或丢 host）
    expect(calls).toEqual([
      "https://a.example.com/dir/page",
      "https://a.example.com/next",
    ]);
  });

  it("相对 Location 为 ../up 时按路径语义解析", async () => {
    const { importUrl, calls } = await setup(async (url) =>
      url === "https://b.example.com/x/y/z" ? redirect(302, "../up") : okHtml(),
    );

    await importUrl("https://b.example.com/x/y/z");

    expect(calls).toEqual([
      "https://b.example.com/x/y/z",
      "https://b.example.com/x/up",
    ]);
  });

  it("重定向超过上限 → 终止（不发无限跳）", async () => {
    let n = 0;
    const { importUrl, calls } = await setup(async () => {
      n += 1;
      return redirect(302, `https://hop${n}.example.com/p`);
    });

    await expect(importUrl("https://hop0.example.com/p")).rejects.toThrow();

    // 上限是 MAX_REDIRECT_HOPS 跳：首次请求 + 最多 MAX_HOPS 次跟随
    expect(calls.length).toBeLessThanOrEqual(MAX_HOPS + 1);
    // 实现现状：跳数耗尽后因末次响应非 2xx 而报「获取 URL 失败」，
    // 而非专门的「重定向过多」文案（见汇报中的 UX 小缺口）。
  });

  it("非 Tauri 环境不做逐跳校验（浏览器无法读 Location），仅单跳请求", async () => {
    const calls: string[] = [];
    vi.doMock("@/services/http-client", () => ({
      isTauriEnv: () => false,
      httpRequest: async (url: string): Promise<Response> => {
        calls.push(url);
        return okHtml();
      },
    }));
    const { importUrl } = await import("./url");

    await importUrl("https://c.example.com/a");
    expect(calls).toEqual(["https://c.example.com/a"]);
  });
});

/**
 * 已知缺口（不在本次修复范围，见汇报）。
 *
 * 前端黑名单是「hostname 字符串比对」，因此下列形式能绕过：
 *   http://localhost./x            —— 结尾点号（FQDN 形式），hostname 为 "localhost."
 *   http://localtest.me/x          —— 公共 DNS 通配到 127.0.0.1
 *   http://127.0.0.1.nip.io/x      —— nip.io 通配 DNS，hostname 非纯数字故不进 IP 分支
 *
 * 注意 `http://127.0.0.1./x` 会被拦（URL 规范化把 IP 的尾点去掉了），
 * 只有「域名 + 尾点」形式漏网。
 *
 * 不修的理由：前端这层已降级为「UX 早失败」，真正的防线在 Rust
 * `http_proxy`（逐跳校验 + 不自动跟随）。修前端只会制造「以为安全了」的错觉。
 * 这里用 it.fails 固化当前行为：一旦前端补上拦截，这些用例会变红，提醒移除标记。
 */
describe("已知缺口：域名形式可绕过前端黑名单", () => {
  it.fails("结尾点号 localhost. 当前不拦截（待 Rust 侧兜底）", () => {
    expect(() => assertPublicHttpUrl("http://localhost./x")).toThrow();
  });

  it.fails("localtest.me（公共 DNS 指向 127.0.0.1）当前不拦截", () => {
    expect(() => assertPublicHttpUrl("http://localtest.me/x")).toThrow();
  });

  it.fails("127.0.0.1.nip.io（通配 DNS）当前不拦截", () => {
    expect(() => assertPublicHttpUrl("http://127.0.0.1.nip.io/x")).toThrow();
  });

  it("对照：IP 末尾点号会被 URL 规范化，仍能拦住", () => {
    expect(() => assertPublicHttpUrl("http://127.0.0.1./x")).toThrow();
  });
});
