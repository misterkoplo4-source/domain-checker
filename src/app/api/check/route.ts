import { NextRequest, NextResponse } from "next/server";

export interface CheckResult {
  raw: string;
  normalized: string;
  submitUrl: string;
  validFormat: boolean;
  reason?: string;
  status: "AKTIF" | "REDIRECT" | "BLOKIR_INDIKASI" | "MATI" | "INVALID";
  httpCode?: number;
  finalUrl?: string;
  title?: string;
  latencyMs?: number;
}

function normalizeAndValidate(rawInput: string): {
  valid: boolean;
  reason?: string;
  normalized: string;
  submitUrl: string;
} {
  let trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, reason: "Kosong", normalized: "", submitUrl: "" };
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = "https://" + trimmed;
  }

  if (trimmed.length > 300) {
    return {
      valid: false,
      reason: "Lebih dari 300 karakter",
      normalized: "",
      submitUrl: trimmed,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      reason: "Format URL tidak valid",
      normalized: "",
      submitUrl: trimmed,
    };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      valid: false,
      reason: "Harus http atau https",
      normalized: "",
      submitUrl: trimmed,
    };
  }

  if (parsed.port) {
    return {
      valid: false,
      reason: "Tidak boleh memakai port",
      normalized: "",
      submitUrl: trimmed,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      reason: "Tidak boleh ada user/password",
      normalized: "",
      submitUrl: trimmed,
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.includes(":")
  ) {
    return {
      valid: false,
      reason: "Bukan IP atau localhost",
      normalized: "",
      submitUrl: trimmed,
    };
  }

  if (!host.includes(".")) {
    return {
      valid: false,
      reason: "Domain tidak lengkap",
      normalized: "",
      submitUrl: trimmed,
    };
  }

  const cleanHost = host.replace(/^www\./, "");
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  const normalized = `${cleanHost}${cleanPath}`;
  const submitUrl = `${parsed.protocol}//${cleanHost}${cleanPath}`;

  return { valid: true, normalized, submitUrl };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawUrl = typeof body?.url === "string" ? body.url : "";
    const check = normalizeAndValidate(rawUrl);

    if (!check.valid) {
      return NextResponse.json<CheckResult>({
        raw: rawUrl,
        normalized: check.normalized,
        submitUrl: check.submitUrl,
        validFormat: false,
        reason: check.reason,
        status: "INVALID",
      });
    }

    const start = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    try {
      const res = await fetch(check.submitUrl, {
        method: "GET",
        redirect: "follow",
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
        },
      });
      clearTimeout(timeout);

      const latencyMs = Date.now() - start;
      const html = await res.text();
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = titleMatch
        ? titleMatch[1].replace(/\s+/g, " ").trim().slice(0, 120)
        : "(Tanpa judul)";

      const finalUrl = res.url || check.submitUrl;
      const isBlocked =
        /internetpositif|trustpositif|komdigi|kominfo|blokir|blocked/i.test(
          finalUrl + " " + title
        );

      const initialHost = new URL(check.submitUrl).hostname.replace(
        /^www\./,
        ""
      );
      const finalHost = new URL(finalUrl).hostname.replace(/^www\./, "");
      const redirected = res.redirected && initialHost !== finalHost;

      let status: CheckResult["status"] = "AKTIF";
      if (isBlocked) status = "BLOKIR_INDIKASI";
      else if (redirected) status = "REDIRECT";

      return NextResponse.json<CheckResult>({
        raw: rawUrl,
        normalized: check.normalized,
        submitUrl: check.submitUrl,
        validFormat: true,
        status,
        httpCode: res.status,
        finalUrl,
        title,
        latencyMs,
      });
    } catch {
      clearTimeout(timeout);
      return NextResponse.json<CheckResult>({
        raw: rawUrl,
        normalized: check.normalized,
        submitUrl: check.submitUrl,
        validFormat: true,
        status: "MATI",
        latencyMs: Date.now() - start,
      });
    }
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
}
