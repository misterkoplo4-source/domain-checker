import { NextRequest, NextResponse } from "next/server";

export type CheckStatus =
  | "AKTIF"
  | "REDIRECT"
  | "BLOKIR_INDIKASI"
  | "MATI"
  | "INVALID";

export interface CheckResult {
  raw: string;
  normalized: string;
  submitUrl: string;
  validFormat: boolean;
  reason?: string;
  status: CheckStatus;
  httpCode?: number;
  title?: string;
  finalUrl?: string;
  latencyMs?: number;
}

function normalizeUrlInput(rawInput: string) {
  const trimmed = rawInput.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withProtocol);
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      return { valid: false, reason: "Domain tidak lengkap" };
    }
    const cleanHost = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    const normalized = `${cleanHost}${cleanPath}`;
    const submitUrl = `${parsed.protocol}//${cleanHost}${cleanPath || "/"}`.replace(
      /\/$/,
      ""
    );

    return {
      valid: true,
      normalized,
      submitUrl: submitUrl || `${parsed.protocol}//${cleanHost}`,
      parsedUrl: parsed,
    };
  } catch {
    return { valid: false, reason: "Format URL tidak valid" };
  }
}

function extractTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return "";
  return match[1].replace(/\s+/g, " ").trim().slice(0, 140);
}

function extractRedirectTarget(html: string, baseUrl: string): string | null {
  const metaMatch = html.match(
    /<meta[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*content\s*=\s*["'][^"']*url\s*=\s*([^"'>\s;]+)[^"']*["'][^>]*>/i
  );
  if (metaMatch?.[1]) {
    try {
      return new URL(metaMatch[1].trim(), baseUrl).toString();
    } catch {}
  }

  const jsMatch = html.match(
    /(?:window\.location(?:\.href)?|location\.(?:href|replace|assign))\s*(?:=|\()\s*["']([^"']+)["']/i
  );
  if (jsMatch?.[1]) {
    try {
      return new URL(jsMatch[1].trim(), baseUrl).toString();
    } catch {}
  }

  return null;
}

async function fetchFollowAll(initialUrl: string, timeoutMs = 8000) {
  const start = Date.now();
  let currentUrl = initialUrl;
  let finalResponse: Response | null = null;
  let html = "";

  for (let hop = 0; hop < 5; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(currentUrl, {
        method: "GET",
        redirect: "follow",
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
      });
      clearTimeout(timer);

      finalResponse = res;
      currentUrl = res.url || currentUrl;

      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("text/html") || contentType === "") {
        html = await res.text();
        const nextTarget = extractRedirectTarget(html, currentUrl);
        if (nextTarget && nextTarget !== currentUrl) {
          currentUrl = nextTarget;
          continue;
        }
      }
      break;
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  return {
    response: finalResponse,
    finalUrl: currentUrl,
    html,
    latencyMs: Date.now() - start,
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const raw = typeof body?.url === "string" ? body.url.trim() : "";

    if (!raw) {
      return NextResponse.json({
        raw: "",
        normalized: "",
        submitUrl: "",
        validFormat: false,
        reason: "URL kosong",
        status: "INVALID",
      } satisfies CheckResult);
    }

    const norm = normalizeUrlInput(raw);
    if (!norm.valid || !norm.normalized || !norm.submitUrl) {
      return NextResponse.json({
        raw,
        normalized: raw,
        submitUrl: raw,
        validFormat: false,
        reason: norm.reason || "Format tidak valid",
        status: "INVALID",
      } satisfies CheckResult);
    }

    try {
      const { response, finalUrl, html, latencyMs } = await fetchFollowAll(
        norm.submitUrl
      );
      const httpCode = response?.status;
      const title = html ? extractTitle(html) : "";
      const combined = `${title} ${finalUrl} ${norm.submitUrl}`.toLowerCase();

      const blockedPattern =
        /internetpositif|trustpositif|komdigi|kominfo|nawala|blokir|blocked by administrator/i;
      const redirectedHost =
        finalUrl &&
        new URL(finalUrl).hostname.toLowerCase().replace(/^www\./, "") !==
          norm.normalized.split("/")[0];

      let status: CheckStatus = "AKTIF";
      if (blockedPattern.test(combined)) {
        status = "BLOKIR_INDIKASI";
      } else if (redirectedHost) {
        status = "REDIRECT";
      } else if (!httpCode || httpCode >= 500) {
        status = "MATI";
      }

      return NextResponse.json({
        raw,
        normalized: norm.normalized,
        submitUrl: norm.submitUrl,
        validFormat: true,
        status,
        httpCode,
        title: title || undefined,
        finalUrl,
        latencyMs,
      } satisfies CheckResult);
    } catch {
      return NextResponse.json({
        raw,
        normalized: norm.normalized,
        submitUrl: norm.submitUrl,
        validFormat: true,
        status: "MATI",
        reason: "Timeout / gagal terhubung",
      } satisfies CheckResult);
    }
  } catch {
    return NextResponse.json(
      {
        raw: "",
        normalized: "",
        submitUrl: "",
        validFormat: false,
        reason: "Request tidak valid",
        status: "INVALID",
      } satisfies CheckResult,
      { status: 400 }
    );
  }
}
