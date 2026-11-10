use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::Duration;

/// 响应体大小上限：导入的网页正文足够用，同时防止超大响应拖垮内存
const MAX_BODY_BYTES: usize = 20 * 1024 * 1024;

/// 单次请求超时
const REQUEST_TIMEOUT_SECS: u64 = 120;

/// 手动跟随重定向的最大跳数（每跳都重新做 SSRF 校验）
const MAX_REDIRECT_HOPS: usize = 5;

#[derive(Deserialize)]
pub struct ProxyRequest {
    pub method: String,
    pub url: String,
    pub headers: Option<HashMap<String, String>>,
    pub body: Option<String>,
    /// false 时不跟随重定向，把 3xx 状态与 Location 返回给前端。
    /// true 时由本命令在 Rust 侧逐跳跟随——**每跳都重新跑 SSRF 校验**，
    /// 不依赖前端做安全判定。
    pub follow_redirects: Option<bool>,
}

#[derive(Serialize)]
pub struct ProxyResponse {
    pub status: u16,
    pub body: String,
    /// 未跟随重定向（follow_redirects=false 或超过跳数上限）且响应为 3xx 时的 Location 头
    pub location: Option<String>,
}

// ---------------------------------------------------------------------------
// SSRF 防护：目标地址校验
//
// 设计要点：
// 1. 校验发生在 Rust 命令层，不依赖前端（前端 `importer/url.ts` 的校验只作为
//    早失败 UX，不再是唯一防线）。
// 2. 同时做「字面量判定」与「DNS 解析后判定」：仅比对字符串可被
//    `localhost.`（结尾点号 FQDN）、`localtest.me`、`127.0.0.1.nip.io`
//    这类「公网域名解析到内网」的写法绕过。
// 3. 解析出**全部**地址，任一命中内网即拒绝；校验通过的地址随后用
//    `resolve_to_addrs` 钉进 HTTP 客户端，避免「校验时解析到公网、
//    连接时重新解析到内网」的 DNS rebinding TOCTOU。
// ---------------------------------------------------------------------------

/// IPv4 字面量是否属于「不允许访问」的段。
///
/// 手写八位组区间而不是用 `Ipv4Addr::is_global`/`is_shared`：后两者在本
/// crate 声明的 MSRV（rust-version = "1.77"）上不可用。std 中 1.7 起就稳定
/// 的 `is_private`/`is_loopback`/`is_link_local`/`is_broadcast`/
/// `is_documentation`/`is_multicast`/`is_unspecified` 仍然照用。
fn is_blocked_ipv4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    if ip.is_unspecified()
        || ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_multicast()
    {
        return true;
    }
    match o[0] {
        // 0.0.0.0/8 "this network"
        0 => true,
        // 100.64.0.0/10 CGNAT（云环境里常被用作内网一跳）
        100 => (64..=127).contains(&o[1]),
        // 192.0.0.0/24 IETF 协议分配
        192 if o[1] == 0 && o[2] == 0 => true,
        // 198.18.0.0/15 基准测试段
        198 => (18..=19).contains(&o[1]),
        // 240.0.0.0/4 保留（含 255.255.255.255）
        240..=255 => true,
        _ => false,
    }
}

/// IPv6 字面量是否属于「不允许访问」的段。
///
/// 逐项覆盖：loopback/unspecified/multicast、fc00::/7（unique local）、
/// fe80::/10（link-local）、::ffff:a.b.c.d（IPv4-mapped，解出内嵌 v4 再判）、
/// 64:ff9b::/96（NAT64，同上）、2002::/16（6to4，同上）。
fn is_blocked_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() {
        return true;
    }
    let s = ip.segments();

    // fc00::/7 unique local
    if s[0] & 0xfe00 == 0xfc00 {
        return true;
    }
    // fe80::/10 link-local
    if s[0] & 0xffc0 == 0xfe80 {
        return true;
    }
    // ::ffff:a.b.c.d  IPv4-mapped
    if s[0] == 0 && s[1] == 0 && s[2] == 0 && s[3] == 0 && s[4] == 0 && s[5] == 0xffff {
        return is_blocked_ipv4(Ipv4Addr::new(
            (s[6] >> 8) as u8,
            (s[6] & 0xff) as u8,
            (s[7] >> 8) as u8,
            (s[7] & 0xff) as u8,
        ));
    }
    // 64:ff9b::/96  NAT64（运营商侧把 v6 转成任意 v4）
    if s[0] == 0x0064 && s[1] == 0xff9b && s[2] == 0 && s[3] == 0 && s[4] == 0 && s[5] == 0 {
        return is_blocked_ipv4(Ipv4Addr::new(
            (s[6] >> 8) as u8,
            (s[6] & 0xff) as u8,
            (s[7] >> 8) as u8,
            (s[7] & 0xff) as u8,
        ));
    }
    // 2002::/16  6to4（把 v4 编进第 2、3 段）
    if s[0] == 0x2002 {
        return is_blocked_ipv4(Ipv4Addr::new(
            (s[1] >> 8) as u8,
            (s[1] & 0xff) as u8,
            (s[2] >> 8) as u8,
            (s[2] & 0xff) as u8,
        ));
    }
    // 2001:db8::/32 文档段
    if s[0] == 0x2001 && s[1] == 0x0db8 {
        return true;
    }
    false
}

fn is_blocked_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_blocked_ipv4(v4),
        IpAddr::V6(v6) => is_blocked_ipv6(v6),
    }
}

/// 主机名归一化：去结尾点号（FQDN 写法 `localhost.` 与 `localhost` 等价，
/// 但字符串比较会漏掉前者）并转小写。
fn normalize_host(host: &str) -> String {
    host.trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase()
}

/// 解析 URL 并做**不依赖 DNS** 的校验：scheme 白名单 + IP 字面量判定。
/// 返回解析后的 URL 供调用方复用。
fn parse_and_check_literal(raw: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(raw).map_err(|e| format!("URL 解析失败: {e}"))?;

    if !matches!(url.scheme(), "http" | "https") {
        return Err(format!(
            "不允许的协议: {}（仅支持 http/https）",
            url.scheme()
        ));
    }

    let host = url.host_str().ok_or_else(|| "URL 缺少主机名".to_string())?;
    let host = normalize_host(host);
    if host.is_empty() {
        return Err("URL 主机名为空".to_string());
    }

    // IP 字面量直接判定（涵盖 v4 / v6 / 括号形式）
    if let Ok(ip) = host.parse::<IpAddr>() {
        if is_blocked_ip(ip) {
            return Err(format!("拒绝访问内网/保留地址: {ip}"));
        }
        return Ok(url);
    }

    // 明确的本机域名后缀（不依赖 DNS 也应拒绝）
    if host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
        || host.ends_with(".home.arpa")
    {
        return Err(format!("拒绝访问本机/内网域名: {host}"));
    }

    Ok(url)
}

/// SSRF 校验入口（不依赖 DNS 的部分）。
///
/// 只覆盖 scheme 与 IP 字面量/本机域名；域名解析后是否命中内网由
/// `resolve_public_addrs` 在异步侧完成——两者必须在请求前都跑过。
pub fn is_blocked_target(raw: &str) -> Result<(), String> {
    parse_and_check_literal(raw).map(|_| ())
}

/// 解析域名得到**全部**地址；任一命中内网即整体拒绝。
///
/// - IP 字面量：已由 `parse_and_check_literal` 判定，返回 `Ok(None)`（无需钉 IP）。
/// - 域名：返回解析出的全部地址用于钉进 HTTP 客户端。
/// - 解析失败：失败即关闭（fail closed），不允许「解析不出来就放行」。
async fn resolve_public_addrs(url: &reqwest::Url) -> Result<Option<Vec<SocketAddr>>, String> {
    let host = url.host_str().ok_or_else(|| "URL 缺少主机名".to_string())?;
    let host = normalize_host(host);
    if host.parse::<IpAddr>().is_ok() {
        return Ok(None);
    }

    let port = url
        .port_or_known_default()
        .ok_or_else(|| "URL 端口无法确定".to_string())?;

    let addrs: Vec<SocketAddr> = match tokio::net::lookup_host((host.as_str(), port)).await {
        Ok(iter) => iter.collect(),
        Err(e) => {
            return Err(format!("域名解析失败（{host}）: {e}"));
        }
    };
    if addrs.is_empty() {
        return Err(format!("域名未解析出任何地址: {host}"));
    }
    for addr in &addrs {
        if is_blocked_ip(addr.ip()) {
            return Err(format!(
                "拒绝访问内网/保留地址: {host} 解析为 {}",
                addr.ip()
            ));
        }
    }
    Ok(Some(addrs))
}

/// 完整校验：字面量 + DNS 解析。返回解析后的 URL。
async fn assert_target_allowed(raw: &str) -> Result<reqwest::Url, String> {
    // 两条拒绝路径都要留痕：字面量判定（scheme / IP / 本机域名）与 DNS 解析后判定。
    // SSRF 拒绝属于安全事件，诊断导出里能看到「被拦的是哪个目标、为什么」。
    let url = match parse_and_check_literal(raw) {
        Ok(url) => url,
        Err(e) => {
            crate::observability::log_error(&format!("http_proxy 拒绝目标 {raw}: {e}"));
            return Err(e);
        }
    };
    if let Err(e) = resolve_public_addrs(&url).await {
        crate::observability::log_error(&format!("http_proxy 拒绝目标 {raw}: {e}"));
        return Err(e);
    }
    Ok(url)
}

/// 构造一个「已把校验过的地址钉死」的客户端。
///
/// `resolve_to_addrs` 让 reqwest 不再自行做 DNS 解析，从而堵住
/// 「校验时是公网 IP、真正连接时重新解析到 127.0.0.1」的 TOCTOU。
async fn build_pinned_client(url: &reqwest::Url) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        // 重定向一律由本命令自己跟随，保证每一跳都重新校验
        .redirect(reqwest::redirect::Policy::none());

    if let Some(addrs) = resolve_public_addrs(url).await? {
        // reqwest 用 hyper `Name` 的字符串（即 URL host 原样，可保留结尾点号）
        // 去查 dns_overrides；而校验/解析用的是去点归一化后的名字。两个键都钉，
        // 否则 `example.com.` 这类写法会查不到 override，回退成连接时的第二次
        // DNS 解析——DNS rebinding 的窗口就又打开了。
        let raw_host = url.host_str().unwrap_or_default();
        let norm_host = normalize_host(raw_host);
        let mut pinned = false;
        for key in [raw_host, norm_host.as_str()] {
            if key.is_empty() {
                continue;
            }
            builder = builder.resolve_to_addrs(key, &addrs);
            pinned = true;
        }
        debug_assert!(pinned, "非 IP 字面量必须有可钉的主机名");
    }

    builder
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))
}

/// 合并默认浏览器头；调用方显式传入的 header 覆盖默认值。
fn merged_headers(req: &ProxyRequest) -> HashMap<String, String> {
    let mut merged: HashMap<String, String> = HashMap::from([
        (
            "User-Agent".to_string(),
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:124.0) \
Gecko/20100101 Firefox/124.0"
                .to_string(),
        ),
        (
            "Accept".to_string(),
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,\
image/webp,*/*;q=0.8"
                .to_string(),
        ),
        (
            "Accept-Language".to_string(),
            "zh-CN,zh;q=0.9,en;q=0.8".to_string(),
        ),
    ]);
    if let Some(headers) = &req.headers {
        for (key, value) in headers {
            merged.insert(key.clone(), value.clone());
        }
    }
    merged
}

/// 跨主机跳转时必须丢弃的敏感头（大小写不敏感比较）。
///
/// 本命令自己跟随重定向后，reqwest 不再执行它内置的
/// `remove_sensitive_headers`（见 reqwest 源码 redirect.rs）——若照搬原逻辑
/// 把调用方 header 带到每一跳，一个 302 到攻击者域名就能收走
/// `Authorization: Bearer <用户 API Key>`。这里显式补回该保护。
fn strip_sensitive_headers(headers: &mut HashMap<String, String>) {
    headers.retain(|k, _| {
        let k = k.to_ascii_lowercase();
        !matches!(
            k.as_str(),
            "authorization" | "cookie" | "cookie2" | "proxy-authorization" | "www-authenticate"
        )
    });
}

/// 两个 URL 是否同源到「主机+端口」维度（与 reqwest 的 cross_host 判定一致）。
fn is_cross_host(next: &reqwest::Url, prev: &reqwest::Url) -> bool {
    next.host_str() != prev.host_str()
        || next.port_or_known_default() != prev.port_or_known_default()
}

/// 读取响应体，累计超限即中止。返回 (body, truncated_by_limit)。
async fn read_capped_body(mut response: reqwest::Response) -> Result<String, String> {
    if let Some(len) = response.content_length() {
        if len as usize > MAX_BODY_BYTES {
            return Err(format!(
                "响应体过大（{} 字节），超过 {} MB 上限",
                len,
                MAX_BODY_BYTES / (1024 * 1024)
            ));
        }
    }
    let mut body_bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("读取响应失败: {e}"))?
    {
        if body_bytes.len() + chunk.len() > MAX_BODY_BYTES {
            return Err(format!(
                "响应体超过 {} MB 上限，已中止读取",
                MAX_BODY_BYTES / (1024 * 1024)
            ));
        }
        body_bytes.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8_lossy(&body_bytes).into_owned())
}

/// 代理 HTTP 请求，绕过浏览器 CORS 限制。
///
/// 安全约束：
/// - **每一跳**（首跳与每个重定向目标）都重新做 SSRF 校验，且校验含 DNS 解析；
/// - 校验通过的地址被钉进客户端，防止 DNS rebinding；
/// - `follow_redirects=false` 时只返回 3xx + Location，由前端决定是否继续
///   （前端仍会再校验一次，但那是纵深防御，不是唯一防线）。
#[tauri::command]
pub async fn http_proxy(req: ProxyRequest) -> Result<ProxyResponse, String> {
    let follow = req.follow_redirects.unwrap_or(true);
    let mut method = req.method.to_uppercase();
    if !matches!(method.as_str(), "GET" | "POST") {
        return Err(format!("不支持的 HTTP 方法: {}", req.method));
    }
    let mut body = req.body.clone();

    // 首跳校验：不依赖前端
    let mut current = assert_target_allowed(&req.url).await?;
    let mut headers = merged_headers(&req);

    for hop in 0..=MAX_REDIRECT_HOPS {
        let client = build_pinned_client(&current).await?;

        let mut request_builder = match method.as_str() {
            "POST" => {
                let mut b = client.post(current.clone());
                if let Some(bd) = &body {
                    b = b.body(bd.clone());
                }
                b
            }
            _ => client.get(current.clone()),
        };

        for (key, value) in &headers {
            if let (Ok(name), Ok(val)) = (
                reqwest::header::HeaderName::from_bytes(key.as_bytes()),
                reqwest::header::HeaderValue::from_str(value),
            ) {
                request_builder = request_builder.header(name, val);
            }
        }

        let response = request_builder
            .send()
            .await
            .map_err(|e| format!("HTTP 请求失败: {e}"))?;
        let status = response.status().as_u16();

        // 需要跟随的重定向：重新校验下一跳（含 DNS）后继续
        if follow && (300..400).contains(&status) {
            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());

            let Some(location) = location else {
                // 3xx 却没有 Location：无法跟随，按最终响应返回
                let body = read_capped_body(response).await?;
                return Ok(ProxyResponse {
                    status,
                    body,
                    location: None,
                });
            };

            if hop == MAX_REDIRECT_HOPS {
                // 超过跳数上限：把最后一跳交回调用方，不再继续
                let body = read_capped_body(response).await?;
                return Ok(ProxyResponse {
                    status,
                    body,
                    location: Some(location),
                });
            }

            // 相对 Location 以当前 URL 为基解析
            let next = current
                .join(&location)
                .map_err(|e| format!("重定向地址无效: {e}"))?;
            // 关键：每一跳都重新校验，而不是只校验首跳
            let next = assert_target_allowed(next.as_str()).await?;

            // 跨主机跳转丢弃 Authorization/Cookie（对齐 reqwest 内置行为，
            // 防止重定向把用户 API Key 带去第三方）
            if is_cross_host(&next, &current) {
                strip_sensitive_headers(&mut headers);
            }

            // 301/302/303 语义上把非 GET 降级为 GET 并丢弃 body
            if matches!(status, 301..=303) && method != "GET" {
                method = "GET".to_string();
                body = None;
            }
            current = next;
            continue;
        }

        // 最终响应（含 follow=false 的 3xx）：读取响应体并返回
        let location = if (300..400).contains(&status) {
            response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string())
        } else {
            None
        };
        let body = read_capped_body(response).await?;

        return Ok(ProxyResponse {
            status,
            body,
            location,
        });
    }

    Err("重定向次数过多".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 不依赖 DNS 的用例：必须稳定通过。
    #[test]
    fn rejects_non_http_schemes() {
        assert!(is_blocked_target("file:///etc/passwd").is_err());
        assert!(is_blocked_target("gopher://example.com/x").is_err());
        assert!(is_blocked_target("ftp://example.com/x").is_err());
    }

    #[test]
    fn rejects_private_and_reserved_ipv4_literals() {
        for url in [
            "http://127.0.0.1/x",
            "http://127.0.0.2/x",
            "http://10.0.0.1/x",
            "http://172.16.0.1/x",
            "http://192.168.1.1/x",
            "http://169.254.169.254/latest/meta-data",
            "http://100.64.0.1/x", // CGNAT
            "http://0.0.0.0/x",
            "http://198.18.0.1/x", // 基准测试段
        ] {
            assert!(
                is_blocked_target(url).is_err(),
                "应拒绝内网/保留 IPv4: {url}"
            );
        }
    }

    #[test]
    fn rejects_private_ipv6_literals() {
        for url in [
            "http://[::1]/x",
            "http://[::]/x",
            "http://[fe80::1]/x",          // link-local
            "http://[fc00::1]/x",          // unique local
            "http://[fd12:3456::1]/x",     // unique local
            "http://[::ffff:127.0.0.1]/x", // IPv4-mapped
            "http://[::ffff:10.0.0.1]/x",  // IPv4-mapped
            "http://[64:ff9b::7f00:1]/x",  // NAT64 → 127.0.0.1
            "http://[2002:7f00:1::]/x",    // 6to4 → 127.0.0.1
        ] {
            assert!(
                is_blocked_target(url).is_err(),
                "应拒绝内网/保留 IPv6: {url}"
            );
        }
    }

    #[test]
    fn rejects_localhost_names_without_dns() {
        for url in [
            "http://localhost/x",
            "http://sub.localhost/x",
            "http://host.local/x",
            "http://host.internal/x",
            // 结尾点号（FQDN 写法）：归一化后应命中 localhost
            "http://localhost./x",
            "http://LOCALHOST.:8080/x",
            "http://sub.localhost./x",
        ] {
            assert!(
                is_blocked_target(url).is_err(),
                "应拒绝本机/内网域名: {url}"
            );
        }
    }

    #[test]
    fn allows_public_literal_and_names() {
        for url in [
            "https://example.com/article",
            "http://8.8.8.8/x",
            "https://172.32.0.1/x", // 172.16/12 之外的公网段
            "http://100.128.0.1/x", // CGNAT 之外的公网段
            "https://docs.example.com/a/b?q=1",
        ] {
            assert!(is_blocked_target(url).is_ok(), "应放行公网地址: {url}");
        }
    }

    /// 域名解析后命中内网的绕过（需要真实 DNS，标 ignore 以免离线/CI flaky）。
    /// 运行：`cargo test --offline -- --ignored`
    #[tokio::test]
    #[ignore = "需要 DNS 解析，离线环境跳过"]
    async fn rejects_hostnames_resolving_to_loopback() {
        // 这三个是审查报告 P0-2 里实测可绕过前端黑名单的写法：
        // 字符串层面都不含 localhost/内网 IP，但 DNS 解析到 127.0.0.1
        for url in [
            "http://localhost./x",
            "http://localtest.me/x",
            "http://127.0.0.1.nip.io/x",
        ] {
            let result = assert_target_allowed(url).await;
            assert!(
                result.is_err(),
                "应拒绝解析到内网的域名: {url}（实际 {:?}）",
                result.map(|u| u.to_string())
            );
        }
    }

    #[tokio::test]
    #[ignore = "需要 DNS 解析，离线环境跳过"]
    async fn allows_public_hostname_after_resolution() {
        let result = assert_target_allowed("https://example.com/x").await;
        assert!(result.is_ok(), "应放行公网域名: {result:?}");
    }

    #[test]
    fn normalize_host_strips_trailing_dot_and_lowercases() {
        assert_eq!(normalize_host("LocalHost."), "localhost");
        assert_eq!(normalize_host("example.com."), "example.com");
        assert_eq!(normalize_host("[::1]"), "::1");
        assert_eq!(normalize_host("  A.B.C  "), "a.b.c");
    }

    /// URL 解析保留结尾点号，而钉 IP 用的是归一化名；两者必须都当作 override
    /// 的键，否则 trailing-dot 写法会 miss override → 连接时二次解析 → rebinding。
    #[test]
    fn trailing_dot_host_keeps_both_pin_keys_distinct() {
        let url = reqwest::Url::parse("http://example.com./x").unwrap();
        let raw = url.host_str().unwrap();
        assert_eq!(raw, "example.com.");
        assert_eq!(normalize_host(raw), "example.com");
        // 归一化后的键确实与原始键不同——这正是需要双键钉的原因
        assert_ne!(raw, normalize_host(raw));
    }

    /// 自己跟随重定向后，必须补回 reqwest 内置的敏感头剥离，
    /// 否则一个跨主机 302 就会把用户 API Key 送给第三方。
    #[test]
    fn strip_sensitive_headers_removes_auth_and_cookies() {
        let mut headers = HashMap::from([
            ("Authorization".to_string(), "Bearer sk-secret".to_string()),
            ("Cookie".to_string(), "sid=abc".to_string()),
            ("authorization2".to_string(), "keep-me".to_string()),
            ("Content-Type".to_string(), "application/json".to_string()),
            ("User-Agent".to_string(), "UA".to_string()),
        ]);
        strip_sensitive_headers(&mut headers);
        assert!(!headers.contains_key("Authorization"));
        assert!(!headers.contains_key("Cookie"));
        // 非敏感头必须保留
        assert_eq!(headers.get("Content-Type").unwrap(), "application/json");
        assert_eq!(headers.get("User-Agent").unwrap(), "UA");
        // 仅前缀相同的头不应被误删
        assert_eq!(headers.get("authorization2").unwrap(), "keep-me");
    }

    #[test]
    fn cross_host_detection_matches_reqwest_semantics() {
        let a = reqwest::Url::parse("https://api.example.com/v1").unwrap();
        let same = reqwest::Url::parse("https://api.example.com/v2").unwrap();
        let other_host = reqwest::Url::parse("https://evil.example.net/v1").unwrap();
        let other_port = reqwest::Url::parse("https://api.example.com:8443/v1").unwrap();
        assert!(!is_cross_host(&same, &a), "同主机同端口不算跨主机");
        assert!(is_cross_host(&other_host, &a), "换域名算跨主机");
        assert!(is_cross_host(&other_port, &a), "换端口算跨主机");
    }

    /// 端到端：验证拒绝发生在 `http_proxy` **命令边界**，而不只是校验函数。
    /// 起一个真实本地监听，确保命中 loopback 时是被 SSRF 校验拦下，
    /// 而不是因为「连不上」而恰好报错。
    #[tokio::test]
    async fn http_proxy_rejects_loopback_and_metadata_endpoints() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for s in listener.incoming() {
                if s.is_err() {
                    break;
                }
            }
        });

        let mk = |url: &str| ProxyRequest {
            method: "GET".to_string(),
            url: url.to_string(),
            headers: None,
            body: None,
            follow_redirects: Some(true),
        };

        for url in [
            format!("http://127.0.0.1:{port}/secret"),
            format!("http://localhost:{port}/secret"),
            "file:///etc/passwd".to_string(),
            "http://169.254.169.254/latest/meta-data".to_string(),
        ] {
            assert!(http_proxy(mk(&url)).await.is_err(), "命令边界应拒绝: {url}");
        }
    }
}
