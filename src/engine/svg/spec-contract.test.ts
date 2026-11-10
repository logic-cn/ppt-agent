import { describe, it, expect } from "vitest";
import {
  validateSvgContract,
  validateSvgSafety,
  SVG_CONTRACT,
} from "./spec-contract";

describe("validateSvgContract", () => {
  it("拒绝无 viewBox 的 svg", () => {
    const errs = validateSvgContract(`<svg><rect/></svg>`);
    expect(errs.length).toBeGreaterThan(0);
  });

  it("接受合规 svg", () => {
    const ok = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect x="10" y="10" width="100" height="50" fill="#111"/></svg>`;
    expect(validateSvgContract(ok)).toHaveLength(0);
  });

  it("拒绝缺少 svg 根元素", () => {
    const errs = validateSvgContract(`<rect/>`);
    expect(errs.some((e) => e.message.includes("svg"))).toBe(true);
    expect(errs[0].code).toBe("svg.contractMissingRoot");
  });

  it("拒绝 viewBox 非 0 0 1280 720", () => {
    const errs = validateSvgContract(
      `<svg viewBox="0 0 800 600"><rect/></svg>`,
    );
    expect(errs.some((e) => e.message.includes("viewBox"))).toBe(true);
    expect(errs[0].code).toBe("svg.contractBadViewBox");
    expect(errs[0].params).toMatchObject({
      required: "0 0 1280 720",
      actual: "0 0 800 600",
    });
  });

  it("拒绝禁用元素 foreignObject", () => {
    const errs = validateSvgContract(
      `<svg viewBox="0 0 1280 720"><foreignObject/></svg>`,
    );
    expect(errs.some((e) => e.message.includes("foreignObject"))).toBe(true);
    expect(errs[0].code).toBe("svg.contractForbiddenElement");
    expect(errs[0].params).toMatchObject({ name: "foreignObject" });
  });

  it("拒绝 script 元素", () => {
    const errs = validateSvgContract(
      `<svg viewBox="0 0 1280 720"><script>alert(1)</script></svg>`,
    );
    expect(errs.some((e) => e.message.includes("script"))).toBe(true);
    expect(errs[0].code).toBe("svg.contractForbiddenElement");
  });

  it("拒绝外部引用 image href 非 data URI", () => {
    const errs = validateSvgContract(
      `<svg viewBox="0 0 1280 720"><image href="https://example.com/a.png"/></svg>`,
    );
    expect(
      errs.some(
        (e) => e.message.includes("外部") || e.message.includes("href"),
      ),
    ).toBe(true);
    expect(errs[0].code).toBe("svg.contractExternalRef");
    expect(errs[0].params).toMatchObject({ url: "https://example.com/a.png" });
  });

  it("接受 data URI 的 image", () => {
    const ok = `<svg viewBox="0 0 1280 720"><image href="data:image/png;base64,AAAA"/></svg>`;
    expect(validateSvgContract(ok)).toHaveLength(0);
  });

  it("拒绝未知元素", () => {
    const errs = validateSvgContract(
      `<svg viewBox="0 0 1280 720"><foo/></svg>`,
    );
    expect(errs.some((e) => e.message.includes("foo"))).toBe(true);
    expect(errs[0].code).toBe("svg.contractUnsupportedElement");
  });

  it("接受含 defs 与渐变定义的合法 svg", () => {
    const ok = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#111"/><stop offset="100%" stop-color="#fff"/></linearGradient></defs><rect x="10" y="10" width="100" height="50" fill="url(#g1)"/></svg>`;
    expect(validateSvgContract(ok)).toHaveLength(0);
    expect(SVG_CONTRACT.allowedElements.has("defs")).toBe(true);
  });

  it("正文里的尖括号不被当成标签", () => {
    const ok = `<svg viewBox="0 0 1280 720"><text x="10" y="20">对比 &lt;b&gt; 与普通方案</text><text x="10" y="60">使用 &lt;script&gt; 会被拒绝</text></svg>`;
    expect(validateSvgContract(ok)).toHaveLength(0);
  });

  it("文本节点内的裸尖括号不被当成标签", () => {
    const ok = `<svg viewBox="0 0 1280 720"><text x="10" y="20">请使用 <b> 加粗强调</text></svg>`;
    expect(validateSvgContract(ok)).toHaveLength(0);
  });

  it("注释里的元素不被判定为标签", () => {
    const ok = `<svg viewBox="0 0 1280 720"><!-- <script>alert(1)</script> --><rect x="1" y="1" width="10" height="10"/></svg>`;
    expect(validateSvgContract(ok)).toHaveLength(0);
  });

  it("正文里的 href 文本不触发外部引用检查", () => {
    const ok = `<svg viewBox="0 0 1280 720"><text x="10" y="20">详见 href="https://example.com"</text></svg>`;
    expect(validateSvgContract(ok)).toHaveLength(0);
  });

  it("SVG_CONTRACT 暴露白名单与尺寸", () => {
    expect(SVG_CONTRACT.width).toBe(1280);
    expect(SVG_CONTRACT.height).toBe(720);
    expect(SVG_CONTRACT.allowedElements.has("rect")).toBe(true);
  });
});

/**
 * 渲染边界的安全校验（validateSvgSafety）。
 *
 * 背景：`SvgViewer` 的 `dangerouslySetInnerHTML` 是全仓唯一的 SVG 注入点。
 * 修复「重开项目丢 SVG」后，`slide.svg` 会从磁盘/导入的项目 JSON 回到内存，
 * 不再是纯粹的「内部生成器产物」——导入来的 JSON 完全可以是第三方构造的。
 * 因此渲染前必须重跑一次安全校验；这里锁定它能挡住的具体攻击向量。
 */
describe("validateSvgSafety（渲染边界）", () => {
  /** 只关心是否报错，不关心文案 */
  const blocked = (svg: string) => validateSvgSafety(svg).length > 0;

  it("放行普通几何/文本 SVG", () => {
    const svg = `<svg viewBox="0 0 1280 720"><rect x="0" y="0" width="10" height="10" fill="#fff"/><text x="10" y="20">hi</text></svg>`;
    expect(validateSvgSafety(svg)).toEqual([]);
  });

  it("拦截事件属性 onload / onerror / onclick", () => {
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><image href="#x" onerror="alert(1)"/></svg>`,
      ),
    ).toBe(true);
    expect(
      blocked(`<svg viewBox="0 0 10 10" onload="alert(1)"><rect/></svg>`),
    ).toBe(true);
    expect(
      blocked(`<svg viewBox="0 0 10 10"><rect onclick="alert(1)"/></svg>`),
    ).toBe(true);
  });

  it("拦截大小写变形与命名空间前缀的事件属性", () => {
    expect(
      blocked(`<svg viewBox="0 0 10 10"><rect ONLOAD="alert(1)"/></svg>`),
    ).toBe(true);
    expect(
      blocked(`<svg viewBox="0 0 10 10"><rect OnClick="alert(1)"/></svg>`),
    ).toBe(true);
    expect(
      blocked(`<svg viewBox="0 0 10 10"><rect xlink:onload="alert(1)"/></svg>`),
    ).toBe(true);
  });

  it("拦截 script / foreignObject / use / a 元素（含大小写与命名空间变形）", () => {
    expect(
      blocked(`<svg viewBox="0 0 10 10"><script>alert(1)</script></svg>`),
    ).toBe(true);
    expect(
      blocked(`<svg viewBox="0 0 10 10"><SCRIPT>alert(1)</SCRIPT></svg>`),
    ).toBe(true);
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><foreignObject><div/></foreignObject></svg>`,
      ),
    ).toBe(true);
    expect(blocked(`<svg viewBox="0 0 10 10"><use href="#evil"/></svg>`)).toBe(
      true,
    );
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><a href="https://evil.example">x</a></svg>`,
      ),
    ).toBe(true);
  });

  it("拦截 javascript: / vbscript: / data:text/html 协议", () => {
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><a href="javascript:alert(1)">x</a></svg>`,
      ),
    ).toBe(true);
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><rect fill="javascript:alert(1)"/></svg>`,
      ),
    ).toBe(true);
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><rect fill="vbscript:msgbox(1)"/></svg>`,
      ),
    ).toBe(true);
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><image href="data:text/html;base64,PHNjcmlwdD4="/></svg>`,
      ),
    ).toBe(true);
  });

  it("拦截协议前的空白/控制字符变形（java\\nscript:）", () => {
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><rect fill="java&#10;script:alert(1)"/></svg>`,
      ),
    ).toBe(true);
  });

  it("拦截指向外部的 url(...)，放行内部 url(#id)", () => {
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><rect fill="url(https://evil.example/x.svg#g)"/></svg>`,
      ),
    ).toBe(true);
    expect(
      blocked(`<svg viewBox="0 0 10 10"><rect fill="url(#grad)"/></svg>`),
    ).toBe(false);
  });

  it("拦截外部 href 引用，放行内部 # 与 data:", () => {
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><image href="https://evil.example/a.png"/></svg>`,
      ),
    ).toBe(true);
    expect(
      blocked(`<svg viewBox="0 0 10 10"><image href="#local"/></svg>`),
    ).toBe(false);
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><image href="data:image/png;base64,AAAA"/></svg>`,
      ),
    ).toBe(false);
  });

  it("属性值里含 `>` 不能把其后的危险属性藏到扫描视野之外", () => {
    // 朴素 indexOf(">") 会在这里截断标签，onload 就逃过检查了
    expect(
      blocked(
        `<svg viewBox="0 0 10 10"><rect alt="a > b" onload="alert(1)"/></svg>`,
      ),
    ).toBe(true);
  });

  it("不校验画布几何（预览支持 3:4 / 1:1，交给 validateSvgContract）", () => {
    const svg = `<svg viewBox="0 0 1080 1440"><rect width="10" height="10"/></svg>`;
    expect(validateSvgSafety(svg)).toEqual([]);
    // 同一份 SVG 在几何契约下会因画布尺寸不匹配被拒
    expect(validateSvgContract(svg).length).toBeGreaterThan(0);
  });
});
