"use client";

import { useEffect, useMemo, useState } from "react";
import type { CheckResult } from "./api/check/route";

export default function DomainCheckerPage() {
  const [input, setInput] = useState("");
  const [results, setResults] = useState<CheckResult[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [filter, setFilter] = useState<string>("ALL");
  const [savedVault, setSavedVault] = useState<string[]>([]);

  useEffect(() => {
    const raw = localStorage.getItem("soloituasik_vault");
    if (raw) {
      try {
        setSavedVault(JSON.parse(raw));
      } catch {}
    }
  }, []);

  const saveToVault = (normalizedList: string[]) => {
    const merged = Array.from(new Set([...savedVault, ...normalizedList]));
    setSavedVault(merged);
    localStorage.setItem("soloituasik_vault", JSON.stringify(merged));
  };

  const clearVault = () => {
    setSavedVault([]);
    localStorage.removeItem("soloituasik_vault");
  };

  const handleScan = async () => {
    const lines = input
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) return;

    const seen = new Set<string>();
    const uniqueLines: string[] = [];
    for (const line of lines) {
      const key = line
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .split(/[?#]/)[0]
        .replace(/\/+$/, "");
      if (!seen.has(key)) {
        seen.add(key);
        uniqueLines.push(line);
      }
    }

    setIsScanning(true);
    setResults([]);
    setProgress({ done: 0, total: uniqueLines.length });

    const concurrency = 5;
    let index = 0;

    const worker = async () => {
      while (index < uniqueLines.length) {
        const currentIdx = index++;
        const url = uniqueLines[currentIdx];
        try {
          const res = await fetch("/api/check", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url }),
          });
          const data: CheckResult = await res.json();
          setResults((prev) => [...prev, data]);
        } catch {
          setResults((prev) => [
            ...prev,
            {
              raw: url,
              normalized: url,
              submitUrl: url,
              validFormat: false,
              reason: "Gagal konek API",
              status: "INVALID",
            },
          ]);
        } finally {
          setProgress((p) => ({ ...p, done: p.done + 1 }));
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    setIsScanning(false);
  };

  const filteredResults = useMemo(() => {
    if (filter === "ALL") return results;
    return results.filter((r) => r.status === filter);
  }, [results, filter]);

  const isTargetGambling = (r: CheckResult) => {
    if (r.httpCode !== 200) return false;
    const targetUrl = r.finalUrl || r.submitUrl || "";
    const combined = `${r.title ?? ""} ${targetUrl} ${
      r.submitUrl ?? ""
    }`.toLowerCase();

    const isErrorOrBlocked =
      /404|not found|internetpositif|trustpositif|komdigi|kominfo|blokir|blocked|access denied/i.test(
        combined
      );
    if (isErrorOrBlocked) return false;

    return /(slot|gacor|toto|casino|judi|maxwin|poker|bandar|pragmatic|pgsoft|slot88|hoki|jp|zeus|bet|sbobet)/i.test(
      combined
    );
  };

  const activeItems = useMemo(
    () =>
      results.filter((r) => r.status === "AKTIF" || r.status === "REDIRECT"),
    [results]
  );

  const copyCleanLinks = () => {
    const text = activeItems
      .map((item) => item.finalUrl || item.submitUrl)
      .join("\n");
    navigator.clipboard.writeText(text);
    saveToVault(
      activeItems.map((i) =>
        (i.finalUrl || i.submitUrl)
          .toLowerCase()
          .replace(/^https?:\/\//, "")
          .replace(/^www\./, "")
          .replace(/\/+$/, "")
      )
    );
    alert(`${activeItems.length} link bersih disalin & disimpan ke Brankas Tim!`);
  };

  const exportCsv = () => {
    const validRows = results.filter(isTargetGambling);
    const header =
      "Target_Judi_URL,HTTP_Code,Title,Original_Input_URL,Normalized\n";
    const rows = validRows
      .map((r) => {
        const targetUrl = r.finalUrl || r.submitUrl;
        return `"${targetUrl}","${r.httpCode ?? ""}","${(r.title ?? "")
          .replace(/"/g, '""')}","${r.submitUrl}","${r.normalized}"`;
      })
      .join("\n");

    const blob = new Blob([header + rows], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `target-judi-${Date.now()}.csv`;
    a.click();
  };

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
              Tim Soloituasik • Real-Time Domain Validator
            </span>
            <h1 className="text-2xl md:text-3xl font-bold mt-1">
              Domain &amp; Link Integrity Checker
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Normalisasi otomatis, deteksi redirect, filter duplikat, dan cek
              status HTTP secara real-time.
            </p>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm">
            <div className="text-slate-400">Tersimpan di Brankas Lokal:</div>
            <div className="flex items-center gap-3 mt-1">
              <span className="text-xl font-bold text-emerald-400">
                {savedVault.length} domain
              </span>
              {savedVault.length > 0 && (
                <button
                  onClick={clearVault}
                  className="text-xs text-rose-400 hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </header>

        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 md:p-6 space-y-4">
          <div className="flex justify-between items-center">
            <label className="text-sm font-medium text-slate-200">
              Tempel Daftar URL / Domain (1 baris = 1 link)
            </label>
            <span className="text-xs text-slate-400">
              Otomatis hapus duplikat sebelum pengecekan
            </span>
          </div>
          <textarea
            rows={6}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              "https://contohdomain1.com/\nwww.contohdomain2.net/login\nhttp://CONTOHDOMAIN1.COM/?utm=1"
            }
            className="w-full rounded-xl bg-slate-950 border border-slate-700 p-3 text-sm font-mono focus:outline-none focus:border-amber-400"
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={handleScan}
              disabled={isScanning || !input.trim()}
              className="px-5 py-2.5 rounded-xl bg-amber-400 text-slate-950 font-semibold text-sm hover:bg-amber-300 disabled:opacity-50"
            >
              {isScanning
                ? `Mengecek (${progress.done}/${progress.total})...`
                : "Mulai Cek Real-Time"}
            </button>

            {results.length > 0 && (
              <>
                <button
                  onClick={copyCleanLinks}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-sm hover:bg-emerald-400"
                >
                  Copy {activeItems.length} Link Aktif + Simpan Brankas
                </button>
                <button
                  onClick={exportCsv}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-200 font-medium text-sm hover:bg-slate-700"
                >
                  Download CSV
                </button>
              </>
            )}
          </div>
        </section>

        {results.length > 0 && (
          <section className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {[
                "ALL",
                "AKTIF",
                "REDIRECT",
                "BLOKIR_INDIKASI",
                "MATI",
                "INVALID",
              ].map((st) => (
                <button
                  key={st}
                  onClick={() => setFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    filter === st
                      ? "bg-amber-400 text-slate-950"
                      : "bg-slate-900 text-slate-300 border border-slate-800"
                  }`}
                >
                  {st} (
                  {st === "ALL"
                    ? results.length
                    : results.filter((r) => r.status === st).length}
                  )
                </button>
              ))}
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-950 text-slate-400 text-xs uppercase">
                  <tr>
                    <th className="p-3">Status</th>
                    <th className="p-3">Bentuk Catat (Normalisasi)</th>
                    <th className="p-3">Judul Halaman / Keterangan</th>
                    <th className="p-3">Tujuan Akhir</th>
                    <th className="p-3">Waktu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {filteredResults.map((item, idx) => {
                    const alreadyInVault = savedVault.includes(item.normalized);
                    return (
                      <tr key={idx} className="hover:bg-slate-800/50">
                        <td className="p-3 whitespace-nowrap">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                              item.status === "AKTIF"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : item.status === "REDIRECT"
                                ? "bg-sky-500/20 text-sky-300"
                                : item.status === "BLOKIR_INDIKASI"
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-rose-500/20 text-rose-300"
                            }`}
                          >
                            {item.status}{" "}
                            {item.httpCode ? `(${item.httpCode})` : ""}
                          </span>
                          {alreadyInVault && (
                            <span className="ml-2 text-[11px] text-amber-400 font-semibold">
                              • Sudah di Brankas
                            </span>
                          )}
                        </td>
                        <td className="p-3 font-mono text-xs text-slate-200">
                          {item.normalized || item.raw}
                        </td>
                        <td className="p-3 text-xs text-slate-300 max-w-xs truncate">
                          {item.title || item.reason || "-"}
                        </td>
                        <td className="p-3 font-mono text-xs text-slate-400 max-w-xs truncate">
                          {item.finalUrl || "-"}
                        </td>
                        <td className="p-3 text-xs text-slate-400 whitespace-nowrap">
                          {item.latencyMs ? `${item.latencyMs} ms` : "-"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
