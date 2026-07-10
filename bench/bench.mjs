// Improved benchmark for @zakkster/lite-og v1.1+
// Measures realistic end-to-end throughput for OG image generation.
//
// Usage:
//   node bench/bench.mjs                 # default 2s per scenario
//   DURATION=5000 node bench/bench.mjs   # custom duration
//   node bench/bench.mjs --json          # machine-readable output
//
// To compare with @vercel/og:
//   1. npm install @vercel/og react react-dom
//   2. Uncomment the @vercel/og section at the bottom and run both benchmarks
//      on the same machine.

import { renderOG } from "../Og.js";

const DURATION_MS = Number(process.env.DURATION) || 2000;
const JSON_OUTPUT = process.argv.includes("--json");

// Emoji payload for the emoji-heavy scene, defined by code point so this file
// stays ASCII-only source (the rendered glyphs are identical to literal emoji).
const EMOJI_SET = [
    0x1f680, 0x1f525, 0x2728, 0x1f48e, 0x1f31f, 0x1f3af, 0x1f9e0, 0x1f4a1,
    0x1f512, 0x1f30d, 0x1f9ea, 0x1f4ca, 0x1f9ec, 0x1f9e9, 0x1f9f8, 0x1f9ff,
    0x1f9ee, 0x1f9f0, 0x1f9f2, 0x1f9ea,
].map((cp) => String.fromCodePoint(cp));

function makeScene(def) {
    return {
        width: 1200,
        height: 630,
        format: "png",
        ...def,
    };
}

// -----------------------------------------------------------------------------
// Test Scenes (covering v1.1 features + realistic usage)

const scenes = {
    "baseline-plain": makeScene({
        background: {
            type: "linear-gradient",
            angle: 135,
            stops: [{ offset: 0, color: "#5b34f8" }, { offset: 1, color: "#1abc9c" }]
        },
        children: [
            { type: "rect", x: 0, y: 0, width: 1200, height: 8, fill: "#ffffff", opacity: 0.4 },
            {
                type: "text",
                text: "Server-side Open Graph images without the WASM tax",
                x: 80, y: 180,
                font: "700 64px sans-serif",
                color: "#ffffff",
                maxWidth: 1040,
                lineHeight: 78
            },
            { type: "text", text: "@zakkster/lite-og v1.1", x: 80, y: 470, font: "32px sans-serif", color: "#e6f7f1" },
            { type: "rect", x: 80, y: 540, width: 320, height: 6, fill: "#ffffff", opacity: 0.6, radius: 3 },
        ]
    }),

    "rich-spans-maxlines": makeScene({
        background: { type: "linear-gradient", angle: 135, stops: [{ offset: 0, color: "#111827" }, { offset: 1, color: "#1e2937" }] },
        children: [
            {
                type: "text",
                x: 80, y: 140,
                maxWidth: 1040,
                maxLines: 3,
                font: "700 48px Inter",
                color: "#f1f5f9",
                spans: [
                    { text: "Build beautiful " },
                    { text: "Open Graph", color: "#fbbf24", font: "700 52px Inter" },
                    { text: " images " },
                    { text: "without the WASM tax", color: "#67e8f9" }
                ]
            },
            { type: "text", text: "Rich text + maxLines benchmark", x: 80, y: 520, font: "28px sans-serif", color: "#94a3b8" }
        ]
    }),

    "long-word-charbreak": makeScene({
        background: "#0f172a",
        children: [
            {
                type: "text",
                text: "SupercalifragilisticexpialidociousTitleThatForcesCharacterLevelWrappingInV1.1PlusMoreTextHere",
                x: 80, y: 200,
                font: "700 42px sans-serif",
                color: "#e0f2fe",
                maxWidth: 1040,
                maxLines: 4,
                lineHeight: 56
            }
        ]
    }),

    "maxlines-ellipsis": makeScene({
        background: "#0b0e14",
        children: [
            {
                type: "text",
                text: "This is a deliberately long title designed to wrap across multiple lines and then demonstrate the new maxLines + ellipsis truncation feature so that the final card stays clean and professional even when content is very long.",
                x: 80, y: 160,
                font: "36px sans-serif",
                color: "#f8fafc",
                maxWidth: 1040,
                maxLines: 3,
                lineHeight: 48
            }
        ]
    }),

    "complex-card": makeScene({
        background: {
            type: "linear-gradient",
            angle: 120,
            stops: [{ offset: 0, color: "#1e3a8a" }, { offset: 1, color: "#312e81" }]
        },
        children: [
            { type: "rect", x: 60, y: 60, width: 1080, height: 510, fill: "#1e2937", radius: 24, opacity: 0.85 },
            { type: "text", text: "Complex Layout Test", x: 100, y: 100, font: "700 52px sans-serif", color: "#fff", maxWidth: 1000 },
            { type: "text", text: "Multiple elements * Rich text * Shapes", x: 100, y: 170, font: "28px sans-serif", color: "#94a3b8" },
            {
                type: "text",
                x: 100, y: 240,
                maxWidth: 1000,
                maxLines: 2,
                font: "32px sans-serif",
                color: "#e0f2fe",
                spans: [
                    { text: "lite-og " },
                    { text: "v1.1", color: "#67e8f9", font: "700 34px sans-serif" },
                    { text: " delivers excellent performance for real-world OG cards." }
                ]
            },
            { type: "rect", x: 100, y: 380, width: 400, height: 8, fill: "#67e8f9", radius: 4 },
            { type: "rect", x: 100, y: 420, width: 300, height: 60, fill: "#1e40af", radius: 12 },
            { type: "text", text: "Learn more ->", x: 120, y: 435, font: "700 28px sans-serif", color: "#fff" }
        ]
    }),

    // -- Stress tests ----------------------------------------------------------
    "stress-many-small-elements": makeScene({
        background: "#0f172a",
        children: Array.from({ length: 80 }, (_, i) => ({
            type: "rect",
            x: 60 + (i % 10) * 110,
            y: 80 + Math.floor(i / 10) * 55,
            width: 90,
            height: 40,
            fill: i % 3 === 0 ? "#334155" : "#1e2937",
            radius: 6,
            opacity: 0.7 + (i % 5) * 0.05
        })).concat([
            {
                type: "text",
                text: "80 small elements stress test",
                x: 80, y: 540,
                font: "700 28px sans-serif",
                color: "#64748b",
                maxWidth: 1040
            }
        ])
    }),

    "stress-emoji-heavy": makeScene({
        background: "#111827",
        children: [
            {
                type: "text",
                // Emoji built from code points to keep source ASCII-only (rendered output is unchanged).
                text: EMOJI_SET.join(" ") + " Performance test with lots of emoji " + EMOJI_SET.slice(0, 10).join(""),
                x: 80, y: 180,
                font: "36px sans-serif",
                color: "#f1f5f9",
                maxWidth: 1040,
                maxLines: 5,
                lineHeight: 52
            },
            {
                type: "text",
                text: "Emoji rendering stress test (system font dependent)",
                x: 80, y: 520,
                font: "24px sans-serif",
                color: "#64748b"
            }
        ]
    }),

    "stress-rich-text-many-spans": makeScene({
        background: "#0b0e14",
        children: [
            {
                type: "text",
                x: 80, y: 120,
                maxWidth: 1040,
                maxLines: 6,
                font: "28px sans-serif",
                color: "#e2e8f0",
                spans: Array.from({ length: 12 }, (_, i) => ({
                    text: `Span${i} `,
                    color: i % 2 === 0 ? "#67e8f9" : "#fbbf24",
                    font: i % 3 === 0 ? "700 30px sans-serif" : undefined
                }))
            }
        ]
    })
};

// Format + scale coverage: the same baseline card re-encoded as JPEG / WebP and
// rendered at 2x DPI. These are what let the benchmark report throughput
// "across formats and scale" (PNG is covered by every scene above).
scenes["format-jpeg"] = { ...scenes["baseline-plain"], format: "jpeg", quality: 0.85 };
scenes["format-webp"] = { ...scenes["baseline-plain"], format: "webp", quality: 0.85 };
scenes["scale-2x"] = { ...scenes["baseline-plain"], scale: 2 };

// -----------------------------------------------------------------------------
// Benchmark runner with better statistics

async function runBenchmark(name, scene, durationMs = DURATION_MS) {
    // Warm-up
    for (let i = 0; i < 5; i++) {
        await renderOG(scene);
    }

    const results = [];
    const start = process.hrtime.bigint();
    const deadline = start + BigInt(durationMs) * 1_000_000n;

    while (process.hrtime.bigint() < deadline) {
        const t0 = process.hrtime.bigint();
        const buf = await renderOG(scene);
        const t1 = process.hrtime.bigint();

        const ms = Number(t1 - t0) / 1_000_000;
        results.push({ ms, bytes: buf.length });
    }

    const elapsedSec = Number(process.hrtime.bigint() - start) / 1e9;
    const count = results.length;

    if (count === 0) {
        console.log(`${name.padEnd(24)} No samples collected`);
        return;
    }

    const times = results.map(r => r.ms).sort((a, b) => a - b);
    const mean = times.reduce((a, b) => a + b, 0) / count;
    const median = times[Math.floor(count / 2)];
    const p95 = times[Math.floor(count * 0.95)];
    const min = times[0];
    const max = times[times.length - 1];
    const throughput = count / elapsedSec;

    const avgBytes = results.reduce((sum, r) => sum + r.bytes, 0) / count;

    const report = {
        name,
        count,
        throughput: Number(throughput.toFixed(1)),
        meanMs: Number(mean.toFixed(2)),
        medianMs: Number(median.toFixed(2)),
        p95Ms: Number(p95.toFixed(2)),
        minMs: Number(min.toFixed(2)),
        maxMs: Number(max.toFixed(2)),
        avgSizeKB: Number((avgBytes / 1024).toFixed(1)),
        durationSec: Number(elapsedSec.toFixed(2))
    };

    if (JSON_OUTPUT) {
        console.log(JSON.stringify(report));
    } else {
        console.log(
            `${name.padEnd(24)} ` +
            `${report.throughput.toString().padStart(6)} cards/sec  ` +
            `| mean ${report.meanMs.toString().padStart(6)}ms  ` +
            `median ${report.medianMs.toString().padStart(6)}ms  ` +
            `p95 ${report.p95Ms.toString().padStart(6)}ms  ` +
            `| ${report.avgSizeKB} KB`
        );
    }

    return report;
}

// -----------------------------------------------------------------------------
// Main

async function main() {
    // Fail fast with a clear message if the peer backend is missing, rather than
    // surfacing a raw missing_canvas OGError from the first render.
    const hasCanvas = await import("@napi-rs/canvas").then(() => true).catch(() => false);
    if (!hasCanvas) {
        console.error("This benchmark needs the peer dependency '@napi-rs/canvas'.");
        console.error("Install it with: npm install @napi-rs/canvas");
        process.exit(1);
    }

    if (!JSON_OUTPUT) {
        console.log(`lite-og v1.1 benchmark  *  ${DURATION_MS}ms per scenario  *  Node ${process.version}\n`);
        console.log("Scenario                  Throughput          Latency stats                     Size");
        console.log("-".repeat(95));
    }

    // Global warm-up: pay the one-time native-init + JIT cost ONCE, before any
    // scenario is timed, so the first measured scenario is not penalized.
    for (let i = 0; i < 8; i++) await renderOG(scenes["baseline-plain"]);

    const reports = [];

    for (const [name, scene] of Object.entries(scenes)) {
        const report = await runBenchmark(name, scene);
        if (report) reports.push(report);
    }

    if (!JSON_OUTPUT) {
        console.log("\n" + "-".repeat(95));
        console.log("Higher throughput + lower latency = better. Run on your hardware for accurate numbers.");
        console.log("\nTo compare with @vercel/og, install it and uncomment the comparison section below.");
    }

    // Optional: Memory usage snapshot
    if (!JSON_OUTPUT) {
        const mem = process.memoryUsage();
        console.log(`\nMemory (RSS): ${(mem.rss / 1024 / 1024).toFixed(1)} MB`);
    }
}

main().catch(console.error);

// -----------------------------------------------------------------------------
// @vercel/og Comparison Template (uncomment + install @vercel/og to use)
/*
import { ImageResponse } from "@vercel/og";

async function vercelOgBench(name, elementFactory, durationMs = DURATION_MS) {
    // Warm-up
    for (let i = 0; i < 3; i++) await elementFactory();

    const results = [];
    const start = process.hrtime.bigint();
    const deadline = start + BigInt(durationMs) * 1_000_000n;

    while (process.hrtime.bigint() < deadline) {
        const t0 = process.hrtime.bigint();
        const res = await elementFactory();
        const buf = Buffer.from(await res.arrayBuffer());
        const t1 = process.hrtime.bigint();
        results.push({ ms: Number(t1 - t0) / 1e6, bytes: buf.length });
    }

    // ... (same stats calculation as above)
    console.log(`[vercel/og] ${name} ...`);
}
*/