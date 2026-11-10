const ALLOWED = new Set([
  "svg",
  "g",
  "rect",
  "circle",
  "ellipse",
  "path",
  "text",
  "tspan",
  "line",
  "polygon",
  "polyline",
  "image",
  "linearGradient",
  "radialGradient",
  "stop",
  "defs",
]);

const FORBIDDEN = new Set(["script", "foreignObject", "use", "a"]);

/**
 * 大小写无关的禁用元素集合。
 *
 * HTML 解析器解析 SVG 时会先小写标签名、再按规范表还原 camelCase
 * （foreignObject → foreignObject），因此 `<SCRIPT>` 会真的成为 script 元素。
 * 禁用集合只按书写形式精确比较会漏掉大小写变体，这里统一归一成本地名再比对。
 */
const FORBIDDEN_LOCAL_NAMES = new Set(
  [...FORBIDDEN].map((name) => name.toLowerCase()),
);

export const SVG_CONTRACT = {
  width: 1280,
  height: 720,
  allowedElements: ALLOWED,
  forbiddenElements: FORBIDDEN,
};

const DEFAULT_CANVAS = { w: 1280, h: 720 };

interface SvgTag {
  name: string;
  raw: string;
  closing: boolean;
}

interface SvgAttr {
  name: string;
  value: string;
}

/**
 * 契约校验结果：code 是稳定语义 id（可映射到 locale key 做界面本地化），
 * message 是中文规范文案（同时用于 LLM 回喂与无法本地化时的兜底展示）。
 */
export interface SvgContractIssue {
  code: string;
  params: Record<string, string | number>;
  message: string;
}

/** 元素名归一：去命名空间前缀并小写（`svg:script` / `<SCRIPT>` → `script`） */
function localElementName(name: string): string {
  const colon = name.indexOf(":");
  const local = colon >= 0 ? name.slice(colon + 1) : name;
  return local.toLowerCase();
}

/**
 * 定位标签结束 `>`：跳过引号内的 `>`。
 *
 * 朴素 indexOf(">") 会被 `alt="a > b"` 这类合法属性值截断，把其后的属性
 * （例如 onload）藏到扫描视野之外——对安全校验来说这就是一条绕过路径。
 */
function findTagEnd(svg: string, from: number): number {
  let quote: string | null = null;
  for (let i = from; i < svg.length; i++) {
    const ch = svg[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

/**
 * 扫描 SVG 的真实标签序列。
 *
 * 与「整篇正则扫标签」相比，这里额外处理两类假阳性来源：
 * - 注释 `<!-- ... -->`：注释内容不是元素；
 * - 文本节点内的裸尖括号（`<text>请使用 <b> 强调</text>`）：`<` 是正文字符，
 *   不是标签起始。
 *
 * 文本节点内只承认 `<text>` / `<tspan>` 为真标签（SVG 规范下 text 的合法子元素），
 * 其余 `<` 一律当字符数据跳过。
 */
function scanTags(svg: string): SvgTag[] {
  const tags: SvgTag[] = [];
  let i = 0;
  let textDepth = 0;

  while (i < svg.length) {
    const lt = svg.indexOf("<", i);
    if (lt < 0) break;

    if (svg.startsWith("<!--", lt)) {
      const end = svg.indexOf("-->", lt + 4);
      i = end < 0 ? svg.length : end + 3;
      continue;
    }

    if (
      textDepth > 0 &&
      !/^<\s*\/?\s*(text|tspan)\b/i.test(svg.slice(lt, lt + 16))
    ) {
      i = lt + 1;
      continue;
    }

    const gt = findTagEnd(svg, lt);
    if (gt < 0) break;
    const raw = svg.slice(lt, gt + 1);
    const m = raw.match(/^<\s*(\/?)\s*([a-zA-Z][\w:-]*)/);
    if (m) {
      const closing = m[1] === "/";
      const name = m[2];
      if (!closing && name.toLowerCase() === "text") textDepth++;
      else if (closing && name.toLowerCase() === "text") {
        textDepth = Math.max(0, textDepth - 1);
      }
      tags.push({ name, raw, closing });
    }
    i = gt + 1;
  }

  return tags;
}

/**
 * 扫描标签内的属性（名 + 值），引号/无引号值都支持。
 *
 * 属性校验必须基于完整的属性解析：只对整段 tag 文本做正则匹配会被
 * 引号内的伪属性、无引号值、大小写变体绕过。
 */
function scanAttributes(raw: string): SvgAttr[] {
  const attrs: SvgAttr[] = [];
  const n = raw.length;
  let i = 0;

  if (raw[i] === "<") i++;
  if (raw[i] === "/") i++;
  // 跳过标签名
  while (i < n && !/[\s/>]/.test(raw[i])) i++;

  while (i < n) {
    while (i < n && /[\s/]/.test(raw[i])) i++;
    if (i >= n || raw[i] === ">") break;

    const nameStart = i;
    while (i < n && !/[\s=/>]/.test(raw[i])) i++;
    const name = raw.slice(nameStart, i);
    if (!name) {
      i++;
      continue;
    }

    while (i < n && /\s/.test(raw[i])) i++;

    let value = "";
    if (raw[i] === "=") {
      i++;
      while (i < n && /\s/.test(raw[i])) i++;
      const quote = raw[i];
      if (quote === '"' || quote === "'") {
        i++;
        const valueStart = i;
        while (i < n && raw[i] !== quote) i++;
        value = raw.slice(valueStart, i);
        if (i < n) i++;
      } else {
        const valueStart = i;
        while (i < n && !/[\s>]/.test(raw[i])) i++;
        value = raw.slice(valueStart, i);
      }
    }
    attrs.push({ name, value });
  }

  return attrs;
}

function codePointToString(code: number): string {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return "";
  return String.fromCodePoint(code);
}

/**
 * 解码属性值里的字符引用（`&#106;` / `&#x6a;` / `&colon;` …）。
 *
 * 浏览器解析属性值时会先做实体解码，再当作 URL/CSS 使用；
 * 若校验器只看原文，`java&#115;cript:` 这类实体混淆就能绕过。
 */
function decodeCharacterRefs(value: string): string {
  return value.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(colon|tab|newline));/gi,
    (_match, hex?: string, dec?: string, named?: string) => {
      if (hex) return codePointToString(Number.parseInt(hex, 16));
      if (dec) return codePointToString(Number.parseInt(dec, 10));
      const namedMap: Record<string, string> = {
        colon: ":",
        tab: "\t",
        newline: "\n",
      };
      return namedMap[(named ?? "").toLowerCase()] ?? "";
    },
  );
}

/**
 * 归一为「协议检查」形式：解码实体、去掉空白/控制字符、小写。
 * 浏览器解析 URL 协议时会忽略这些字符，校验器必须同样处理。
 */
function normalizeForSchemeCheck(value: string): string {
  return decodeCharacterRefs(value)
    .replace(/[\u0000-\u0020\u007f]/g, "")
    .toLowerCase();
}

const DANGEROUS_SCHEME_RE = /(?:javascript|vbscript):/;
const DANGEROUS_DATA_HTML_RE = /data:text\/html/;
const URL_FUNCTION_RE = /url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi;

function truncate(value: string, max = 120): string {
  return value.length > max ? `${value.slice(0, max - 3)}...` : value;
}

/**
 * 属性级校验（契约层与渲染层共用，见 `validateSvgSafety`）。
 *
 * 拦截三类持久化 XSS / 外部请求向量：
 * 1. 任何以 `on` 开头的事件属性（onload / onerror / onclick …）；
 * 2. 属性值含 `javascript:` / `vbscript:` / `data:text/html`（含实体混淆与空字符混淆）；
 * 3. `url(...)` 指向外部资源（只允许 `url(#内部引用)`）；
 * 4. href/xlink:href 指向外部资源（data:/# 之外一律拒绝）。
 */
function collectAttributeIssues(
  tags: SvgTag[],
  errors: SvgContractIssue[],
): void {
  for (const tag of tags) {
    if (tag.closing) continue;

    for (const attr of scanAttributes(tag.raw)) {
      const attrLocalName = localElementName(attr.name);

      // 1. 事件处理器属性
      if (attrLocalName.startsWith("on")) {
        errors.push({
          code: "svg.contractUnsupportedAttribute",
          params: { attr: attr.name, name: tag.name },
          message: `禁止的事件属性 ${attr.name}（SVG 不允许脚本事件处理器）`,
        });
        continue;
      }

      if (!attr.value) continue;

      // 2. 危险协议 / data:text/html
      const compact = normalizeForSchemeCheck(attr.value);
      if (
        DANGEROUS_SCHEME_RE.test(compact) ||
        DANGEROUS_DATA_HTML_RE.test(compact)
      ) {
        errors.push({
          code: "svg.contractExternalRef",
          params: { attr: attr.name, url: truncate(attr.value) },
          message: `禁止的危险属性值: ${attr.name}="${truncate(attr.value)}"`,
        });
        continue;
      }

      // 3. url(...)：只允许内部引用
      const decodedValue = decodeCharacterRefs(attr.value);
      URL_FUNCTION_RE.lastIndex = 0;
      let urlMatch: RegExpExecArray | null;
      while ((urlMatch = URL_FUNCTION_RE.exec(decodedValue)) !== null) {
        const target = urlMatch[2].trim();
        if (target.startsWith("#")) continue;
        errors.push({
          code: "svg.contractExternalRef",
          params: { attr: attr.name, url: truncate(target) },
          message: `禁止外部 url() 引用: ${attr.name}="url(${truncate(target)})"`,
        });
      }

      // 4. 外部引用资源
      if (attrLocalName === "href") {
        const target = decodedValue.trim();
        const lowerTarget = target.toLowerCase();
        if (!lowerTarget.startsWith("data:") && !target.startsWith("#")) {
          errors.push({
            code: "svg.contractExternalRef",
            params: { attr: attr.name, url: truncate(target) },
            message: `禁止外部引用资源: ${attr.name}="${truncate(target)}"`,
          });
        }
      }
    }
  }
}

function collectForbiddenElements(
  tags: SvgTag[],
  errors: SvgContractIssue[],
): void {
  for (const tag of tags) {
    if (tag.closing) continue;
    if (FORBIDDEN_LOCAL_NAMES.has(localElementName(tag.name))) {
      errors.push({
        code: "svg.contractForbiddenElement",
        params: { name: tag.name },
        message: `禁止的 SVG 元素 <${tag.name}>`,
      });
    }
  }
}

/**
 * 渲染边界的安全校验：只拦危险元素/属性，不校验画布几何契约。
 *
 * SvgViewer 的 `dangerouslySetInnerHTML` 是信任边界，持久化/导入的 svg
 * 不再是「内部生成器产物」，因此注入前必须跑一遍；这里不校验 viewBox，
 * 因为预览支持多种画布格式（16:9 / 3:4 / 1:1）。
 */
export function validateSvgSafety(svg: string): SvgContractIssue[] {
  const tags = scanTags(svg);
  const errors: SvgContractIssue[] = [];
  collectForbiddenElements(tags, errors);
  collectAttributeIssues(tags, errors);
  return errors;
}

export function validateSvgContract(
  svg: string,
  expected?: { w: number; h: number },
): SvgContractIssue[] {
  const canvas = expected ?? DEFAULT_CANVAS;
  const requiredViewBox = `0 0 ${canvas.w} ${canvas.h}`;
  const errors: SvgContractIssue[] = [];

  const tags = scanTags(svg);

  const rootTag = tags.find(
    (t) => !t.closing && t.name.toLowerCase() === "svg",
  );
  if (!rootTag) {
    errors.push({
      code: "svg.contractMissingRoot",
      params: {},
      message: "缺少 <svg> 根元素",
    });
    return errors;
  }

  const vb = rootTag.raw.match(/viewBox=["']([^"']+)["']/i);
  if (!vb) {
    errors.push({
      code: "svg.contractMissingViewBox",
      params: {},
      message: "svg 缺少 viewBox",
    });
    return errors;
  }
  const normalized = vb[1].trim().replace(/,/g, " ").replace(/\s+/g, " ");
  if (normalized !== requiredViewBox) {
    errors.push({
      code: "svg.contractBadViewBox",
      params: { required: requiredViewBox, actual: vb[1].trim() },
      message: `viewBox 必须为 "${requiredViewBox}"，实际 "${vb[1].trim()}"`,
    });
  }

  for (const t of tags) {
    if (t.closing) continue;
    if (t.name === "svg") continue;

    if (FORBIDDEN_LOCAL_NAMES.has(localElementName(t.name))) {
      errors.push({
        code: "svg.contractForbiddenElement",
        params: { name: t.name },
        message: `禁止的 SVG 元素 <${t.name}>`,
      });
      continue;
    }
    if (!ALLOWED.has(t.name)) {
      errors.push({
        code: "svg.contractUnsupportedElement",
        params: { name: t.name },
        message: `不支持的 SVG 元素 <${t.name}>`,
      });
    }
  }

  // 属性级安全校验与渲染层同源：事件属性、危险协议、外部 url()/href
  collectAttributeIssues(tags, errors);

  // 裁剪/蒙版/滤镜属性检查：导出端（pptx-translator）不实现这三类效果，
  // 预览被裁剪的内容导出后会原样画出——契约层直接拦下并回喂重画
  const clipAttrRegex = /\s(clip-path|mask|filter)\s*=\s*["'][^"']*["']/i;
  for (const t of tags) {
    if (t.closing) continue;
    if (t.name === "svg") continue;
    const m = t.raw.match(clipAttrRegex);
    if (m) {
      errors.push({
        code: "svg.contractUnsupportedAttribute",
        params: { attr: m[1].trim(), name: t.name },
        message: `不支持的属性 ${m[1].trim()}（导出不裁剪/不蒙版，需改用几何形状表达）`,
      });
    }
  }

  return errors;
}
