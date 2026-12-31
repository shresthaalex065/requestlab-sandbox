"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Clock, History, Loader2, Send, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
type HttpMethod = (typeof METHODS)[number];

const ECHO_PATH = "/api/lab/echo";
const HISTORY_KEY = "requestlab:history:v1";
const HISTORY_LIMIT = 6;
const REQUEST_TIMEOUT_MS = 10_000;

const DEFAULT_HEADERS = `{\n  "Accept": "application/json"\n}`;
const DEFAULT_POST_BODY = `{\n  "message": "hello from RequestLab",\n  "lab": "requestlab"\n}`;

interface HistoryEntry {
  id: string;
  method: HttpMethod;
  url: string;
  headersText: string;
  bodyText: string;
  status: number;
  latencyMs: number;
  at: string;
}

interface EchoResponse {
  ok?: boolean;
  echo?: {
    method: string;
    path: string;
    receivedAt: string;
    headers: Record<string, string>;
    body: unknown;
    bodyBytes: number;
  };
  error?: string;
}

interface ResponseView {
  status: number;
  statusText: string;
  latencyMs: number;
  headers: Array<[string, string]>;
  bodyText: string;
  isJson: boolean;
  at: number;
}

const PRESETS: Array<{
  label: string;
  method: HttpMethod;
  headers: string;
  body: string;
}> = [
  {
    label: "GET echo",
    method: "GET",
    headers: `{\n  "Accept": "application/json"\n}`,
    body: "",
  },
  {
    label: "POST JSON",
    method: "POST",
    headers: `{\n  "Accept": "application/json",\n  "Content-Type": "application/json"\n}`,
    body: DEFAULT_POST_BODY,
  },
  {
    label: "PATCH JSON",
    method: "PATCH",
    headers: `{\n  "Accept": "application/json",\n  "Content-Type": "application/json"\n}`,
    body: `{\n  "status": "patched",\n  "lab": "requestlab"\n}`,
  },
];

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function displayTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function methodTone(method: HttpMethod): string {
  switch (method) {
    case "GET":
      return "text-[var(--accent-cyan)]";
    case "POST":
      return "text-[var(--status-live)]";
    case "DELETE":
      return "text-[var(--accent-signal)]";
    default:
      return "text-[var(--accent-signal-hover)]";
  }
}

export function RequestLab() {
  const idPrefix = useId();
  const [method, setMethod] = useState<HttpMethod>("POST");
  const [url, setUrl] = useState(ECHO_PATH);
  const [headersText, setHeadersText] = useState(DEFAULT_HEADERS);
  const [bodyText, setBodyText] = useState(DEFAULT_POST_BODY);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<ResponseView | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const raw = window.localStorage.getItem(HISTORY_KEY);
        if (!raw) return;
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const safe = parsed.filter(
            (item): item is HistoryEntry =>
              Boolean(item) &&
              typeof item === "object" &&
              typeof (item as HistoryEntry).method === "string" &&
              typeof (item as HistoryEntry).url === "string" &&
              typeof (item as HistoryEntry).status === "number"
          );
          setHistory(safe.slice(0, HISTORY_LIMIT));
        }
      } catch {
        // Corrupt or unavailable storage: start with an empty history.
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const persistHistory = useCallback((next: HistoryEntry[]) => {
    setHistory(next);
    try {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    } catch {
      // Storage may be full or blocked; the in-memory list still works.
    }
  }, []);

  const applyPreset = (preset: (typeof PRESETS)[number]) => {
    setMethod(preset.method);
    setHeadersText(preset.headers);
    setBodyText(preset.body);
    setError(null);
  };

  const reuseEntry = (entry: HistoryEntry) => {
    setMethod(entry.method);
    setUrl(entry.url);
    setHeadersText(entry.headersText);
    setBodyText(entry.bodyText);
    setError(null);
  };

  const clearHistory = () => {
    persistHistory([]);
  };

  const handleSend = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setResponse(null);

    let target: URL;
    try {
      target = new URL(url.trim() || "/", window.location.origin);
    } catch {
      setError("Enter a valid URL such as /api/lab/echo.");
      return;
    }
    if (target.origin !== window.location.origin || target.pathname !== ECHO_PATH) {
      setError(
        "RequestLab only sends to /api/lab/echo on this site. It is a lab, not an open proxy."
      );
      return;
    }

    const parsedHeaders: Record<string, string> = {};
    const trimmedHeaders = headersText.trim();
    if (trimmedHeaders) {
      let decoded: unknown;
      try {
        decoded = JSON.parse(trimmedHeaders);
      } catch {
        setError("Headers must be a valid JSON object, for example { \"Accept\": \"application/json\" }.");
        return;
      }
      if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
        setError("Headers must be a JSON object of header names to string values.");
        return;
      }
      for (const [key, value] of Object.entries(decoded as Record<string, unknown>)) {
        if (!/^[A-Za-z0-9-]+$/.test(key)) {
          setError(`Header name "${key}" contains unsupported characters.`);
          return;
        }
        if (typeof value !== "string") {
          setError(`Header "${key}" must have a string value.`);
          return;
        }
        parsedHeaders[key] = value;
      }
    }

    const trimmedBody = bodyText.trim();
    const sendsBody = method !== "GET" && trimmedBody.length > 0;
    if (sendsBody) {
      try {
        JSON.parse(trimmedBody);
      } catch {
        setError("Request body must be valid JSON.");
        return;
      }
      const hasContentType = Object.keys(parsedHeaders).some(
        (key) => key.toLowerCase() === "content-type"
      );
      if (!hasContentType) {
        parsedHeaders["Content-Type"] = "application/json";
      }
    } else {
      const contentTypeKey = Object.keys(parsedHeaders).find(
        (key) => key.toLowerCase() === "content-type"
      );
      if (contentTypeKey) delete parsedHeaders[contentTypeKey];
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    setSending(true);
    const startedAt = performance.now();

    try {
      const res = await fetch(target.pathname + target.search, {
        method,
        headers: parsedHeaders,
        body: sendsBody ? trimmedBody : undefined,
        signal: controller.signal,
        cache: "no-store",
      });
      const latencyMs = Math.round(performance.now() - startedAt);
      const text = await res.text();
      let bodyTextOut = text;
      let isJson = false;
      if (text) {
        try {
          const parsed: unknown = JSON.parse(text);
          bodyTextOut = JSON.stringify(parsed, null, 2);
          isJson = true;
        } catch {
          bodyTextOut = text;
        }
      }

      const resHeaders: Array<[string, string]> = [];
      res.headers.forEach((value, key) => resHeaders.push([key, value]));
      resHeaders.sort((a, b) => a[0].localeCompare(b[0]));

      setResponse({
        status: res.status,
        statusText: res.statusText,
        latencyMs,
        headers: resHeaders,
        bodyText: bodyTextOut,
        isJson,
        at: Date.now(),
      });

      const data = (() => {
        if (!isJson) return null;
        try {
          return JSON.parse(text) as EchoResponse;
        } catch {
          return null;
        }
      })();
      if (!res.ok) {
        setError(data?.error ?? `Request failed with HTTP ${res.status}.`);
      }

      const entry: HistoryEntry = {
        id: makeId(),
        method,
        url: target.pathname + target.search,
        headersText,
        bodyText,
        status: res.status,
        latencyMs,
        at: new Date().toISOString(),
      };
      persistHistory([entry, ...history].slice(0, HISTORY_LIMIT));
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("Request timed out after 10 seconds.");
      } else {
        setError("Network error: could not reach /api/lab/echo.");
      }
    } finally {
      window.clearTimeout(timeoutId);
      abortRef.current = null;
      setSending(false);
    }
  };

  const inputClass =
    "w-full rounded-xl border border-[color-mix(in_srgb,var(--edge)_12%,transparent)] bg-[var(--bg-inset)] px-3.5 py-2.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-signal)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-signal)]/40";
  const labelClass =
    "mb-1.5 block font-mono text-[11px] uppercase tracking-[0.1em] text-[var(--ink-secondary)]";

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <form
        onSubmit={handleSend}
        className="space-y-5 rounded-2xl border border-[color-mix(in_srgb,var(--edge)_8%,transparent)] bg-[var(--bg-surface)] p-5 sm:p-6 lg:col-span-7"
        noValidate
      >
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyPreset(preset)}
              className="cursor-pointer rounded-full border border-[color-mix(in_srgb,var(--edge)_12%,transparent)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-[11px] text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-signal)] hover:text-[var(--ink-primary)]"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-[130px_1fr]">
          <div>
            <label htmlFor={`${idPrefix}-method`} className={labelClass}>
              Method
            </label>
            <select
              id={`${idPrefix}-method`}
              value={method}
              onChange={(e) => setMethod(e.target.value as HttpMethod)}
              className={cn(inputClass, "cursor-pointer font-mono")}
            >
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${idPrefix}-url`} className={labelClass}>
              Request URL
            </label>
            <input
              id={`${idPrefix}-url`}
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder={ECHO_PATH}
              className={cn(inputClass, "font-mono")}
            />
          </div>
        </div>

        <div>
          <label htmlFor={`${idPrefix}-headers`} className={labelClass}>
            Headers (JSON object)
          </label>
          <textarea
            id={`${idPrefix}-headers`}
            value={headersText}
            onChange={(e) => setHeadersText(e.target.value)}
            rows={4}
            spellCheck={false}
            className={cn(inputClass, "resize-y font-mono text-xs leading-relaxed")}
          />
        </div>

        <div>
          <label htmlFor={`${idPrefix}-body`} className={labelClass}>
            JSON body {method === "GET" ? "(not sent with GET)" : "(optional)"}
          </label>
          <textarea
            id={`${idPrefix}-body`}
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            rows={6}
            spellCheck={false}
            disabled={method === "GET"}
            className={cn(
              inputClass,
              "resize-y font-mono text-xs leading-relaxed disabled:cursor-not-allowed disabled:opacity-50"
            )}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={sending}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[var(--accent-signal)] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-signal-hover)] disabled:cursor-wait disabled:opacity-70"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{sending ? "Sending…" : "Send Request"}</span>
          </button>
          <p className="text-xs text-[var(--ink-muted)]">
            Same-origin only · target <code className="font-mono">/api/lab/echo</code> · 16 KB body cap
          </p>
        </div>

        <p role="status" aria-live="polite" className="sr-only">
          {sending
            ? "Sending request"
            : response
              ? `Response ${response.status} ${response.statusText} in ${response.latencyMs} milliseconds`
              : ""}
        </p>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--accent-signal)_45%,transparent)] bg-[color-mix(in_srgb,var(--accent-signal)_8%,transparent)] px-4 py-3 text-sm text-[var(--ink-primary)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-signal)]" aria-hidden="true" />
            <p>{error}</p>
          </div>
        )}
      </form>

      <div className="space-y-6 lg:col-span-5">
        <section
          aria-label="Response"
          aria-live="polite"
          className="rounded-2xl border border-[color-mix(in_srgb,var(--edge)_8%,transparent)] bg-[var(--bg-surface)] p-5 sm:p-6"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-secondary)]">
              Response
            </h2>
            {response && (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-muted)]">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                {response.latencyMs} ms
              </span>
            )}
          </div>

          {!response ? (
            <p className="mt-4 text-sm text-[var(--ink-muted)]">
              Send a request to see the status, latency, echoed headers, and response body here.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "rounded-full px-2.5 py-1 font-mono text-xs font-semibold",
                    response.status >= 200 && response.status < 300
                      ? "bg-[color-mix(in_srgb,var(--status-live)_16%,transparent)] text-[var(--status-live)]"
                      : "bg-[color-mix(in_srgb,var(--accent-signal)_16%,transparent)] text-[var(--accent-signal-hover)]"
                  )}
                >
                  {response.status} {response.statusText}
                </span>
                <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                  {response.headers.length} headers
                </span>
              </div>

              <details className="group rounded-xl border border-[color-mix(in_srgb,var(--edge)_8%,transparent)] bg-[var(--bg-inset)] p-3.5">
                <summary className="cursor-pointer font-mono text-[11px] uppercase tracking-[0.1em] text-[var(--ink-secondary)]">
                  Response headers
                </summary>
                <dl className="mt-3 space-y-1.5 font-mono text-[11px]">
                  {response.headers.map(([key, value]) => (
                    <div key={key} className="flex flex-wrap gap-x-2">
                      <dt className="text-[var(--accent-cyan)]">{key}:</dt>
                      <dd className="break-all text-[var(--ink-secondary)]">{value}</dd>
                    </div>
                  ))}
                </dl>
              </details>

              <div>
                <p className="mb-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-[var(--ink-secondary)]">
                  Body {response.isJson && "· formatted JSON"}
                </p>
                <pre className="max-h-72 overflow-auto rounded-xl border border-[color-mix(in_srgb,var(--edge)_8%,transparent)] bg-[var(--bg-inset)] p-3.5 font-mono text-[11px] leading-relaxed text-[var(--ink-primary)]">
                  <code>{response.bodyText || "(empty body)"}</code>
                </pre>
              </div>
            </div>
          )}
        </section>

        <section
          aria-label="Recent requests"
          className="rounded-2xl border border-[color-mix(in_srgb,var(--edge)_8%,transparent)] bg-[var(--bg-surface)] p-5 sm:p-6"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-secondary)]">
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              Recent requests
            </h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 font-mono text-[11px] text-[var(--ink-muted)] transition-colors hover:text-[var(--accent-signal)]"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Clear
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <p className="mt-4 text-sm text-[var(--ink-muted)]">
              Your last six requests are saved in this browser only.
            </p>
          ) : (
            <ul className="mt-4 space-y-2">
              {history.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => reuseEntry(entry)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-[color-mix(in_srgb,var(--edge)_8%,transparent)] bg-[var(--bg-inset)] px-3.5 py-2.5 text-left transition-colors hover:border-[color-mix(in_srgb,var(--accent-signal)_40%,transparent)]"
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 font-mono text-xs">
                        <span className={cn("font-semibold", methodTone(entry.method))}>
                          {entry.method}
                        </span>
                        <span className="truncate text-[var(--ink-primary)]">{entry.url}</span>
                      </span>
                      <span className="mt-1 block font-mono text-[10px] text-[var(--ink-muted)]">
                        {entry.status} · {entry.latencyMs} ms · {displayTime(entry.at)}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                      Reuse
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
