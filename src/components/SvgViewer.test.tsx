import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { SvgViewer } from "./SvgViewer";

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect x="10" y="10" width="300" height="120" fill="#111"/><text x="40" y="60" font-size="32" fill="#fff">标题</text></svg>`;

describe("SvgViewer", () => {
  it("将 svg 字符串渲染为容器内的 <svg> 元素", () => {
    render(<SvgViewer svg={SAMPLE_SVG} />);
    const svg = document.querySelector("svg");
    expect(svg).toBeTruthy();
  });

  it("容器内 svg 的 viewBox 为 0 0 1280 720", () => {
    render(<SvgViewer svg={SAMPLE_SVG} />);
    const svg = document.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 1280 720");
  });

  it("容器保持 16:9 比例（aspect-ratio 样式存在）", () => {
    const { container } = render(<SvgViewer svg={SAMPLE_SVG} />);
    const wrapper = container.querySelector("[data-svg-viewer]")!;
    expect(wrapper.getAttribute("style")).toContain("aspect-ratio: 16 / 9");
  });

  it("支持可选 className", () => {
    const { container } = render(
      <SvgViewer svg={SAMPLE_SVG} className="my-class" />,
    );
    const wrapper = container.querySelector("[data-svg-viewer]")!;
    expect(wrapper.className).toContain("my-class");
  });

  it("status=loading 显示生成中", () => {
    const { container } = render(<SvgViewer svg="" status="loading" />);
    expect(container.textContent).toContain("生成中");
  });

  it("status=error 显示错误信息", () => {
    const { container } = render(
      <SvgViewer svg="" status="error" errorMessage="网络超时" />,
    );
    expect(container.textContent).toContain("网络超时");
  });

  it("status=empty 显示暂无内容", () => {
    const { container } = render(<SvgViewer svg="" status="empty" />);
    expect(container.textContent).toContain("暂无内容");
  });

  it("空 svg 自动推断为 empty 状态", () => {
    const { container } = render(<SvgViewer svg="" />);
    expect(container.textContent).toContain("暂无内容");
  });
});

/**
 * 渲染边界回归：来自磁盘 / 导入项目 JSON 的 svg 是不可信输入。
 *
 * 修复「重开项目丢 SVG」后，svg 会重新从持久化回到内存，导入的项目 JSON
 * 完全可能由第三方构造。SvgViewer 是唯一的 dangerouslySetInnerHTML 注入点，
 * 必须在注入前拦下危险内容——否则等于给恶意项目文件开了一条 XSS 到 IPC 的路。
 */
describe("SvgViewer 安全边界：危险 svg 不得注入 DOM", () => {
  it("含事件属性的 svg 被替换为错误占位，DOM 里没有 svg", () => {
    const evil = `<svg viewBox="0 0 1280 720"><image href="#x" onerror="alert(1)"/></svg>`;
    const { container } = render(<SvgViewer svg={evil} />);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("[data-svg-blocked]")).toBeTruthy();
  });

  it("含 <script> 的 svg 被拦下", () => {
    const evil = `<svg viewBox="0 0 1280 720"><script>alert(1)</script></svg>`;
    const { container } = render(<SvgViewer svg={evil} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("[data-svg-blocked]")).toBeTruthy();
  });

  it("含外部 url() 引用的 svg 被拦下", () => {
    const evil = `<svg viewBox="0 0 1280 720"><rect fill="url(https://evil.example/x.svg#g)"/></svg>`;
    const { container } = render(<SvgViewer svg={evil} />);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("[data-svg-blocked]")).toBeTruthy();
  });

  it("正常 svg 不受影响，仍会被渲染", () => {
    const { container } = render(<SvgViewer svg={SAMPLE_SVG} />);
    expect(container.querySelector("svg")).toBeTruthy();
    expect(container.querySelector("[data-svg-blocked]")).toBeNull();
  });
});
