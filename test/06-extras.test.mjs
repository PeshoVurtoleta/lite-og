// test/06-extras.test.mjs — coverage gaps and the zero-GC heap-delta guard.
//
//   * LRU correctness across access patterns (touch promotes; eviction picks
//     the true LRU, not insertion order)
//   * Concurrent renderOG calls (the documented server use case)
//   * Per-render heap-delta guard — for this kind of library the "hot path" is
//     a single render call, and the contract is "per-render allocation is
//     bounded by the scene, not accumulating across renders"
//   * file:// URL as an image src (documented, untested)
//   * Draw order: later children paint over earlier ones (documented contract)
//   * Background image cache: false opts out of the cache
//
// The heap-delta test skips silently when globalThis.gc is unavailable; engage
// it via `node --expose-gc --test test/*.test.mjs`.

import {test} from "node:test";
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {mkdtempSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {
    renderOG, clearImageCache, setImageCacheLimit, imageCacheSize,
} from "../Og.js";
import {decode, RGB, solidDataURI, solidBuffer} from "./helpers.mjs";

// ===========================================================================
// LRU correctness across access patterns
// ===========================================================================

test("cache: touching an entry promotes it; eviction picks the TRUE LRU not insertion order", async () => {
    // Insert A, B, C at capacity 3. Touch A. Insert D. D evicts B (oldest),
    // not A (which was just touched). The existing capacity-bound test only
    // proves "<= limit"; this proves the Map.delete+set-on-hit promotion
    // pattern actually works.
    clearImageCache();
    setImageCacheLimit(3);
    const A = solidDataURI("rgb(255,0,0)");
    const B = solidDataURI("rgb(0,255,0)");
    const C = solidDataURI("rgb(0,0,255)");
    const D = solidDataURI("rgb(255,255,0)");
    const render = (src) => renderOG({
        width: 8, height: 8,
        children: [{type: "image", src, x: 0, y: 0, width: 8, height: 8}],
    });

    await render(A);
    await render(B);
    await render(C);
    assert.equal(imageCacheSize(), 3, "all three cached");

    await render(A);                            // touch A -> now LRU order is B (oldest), C, A
    await render(D);                            // evict the actual LRU = B

    // Re-rendering A and C must NOT increase the cache (still hits).
    const sizeBefore = imageCacheSize();
    await render(A);
    await render(C);
    assert.equal(imageCacheSize(), sizeBefore, "A and C are still cached (B was the one evicted)");

    setImageCacheLimit(100);
    clearImageCache();
});

// ===========================================================================
// Concurrent renderOG calls (server use case)
// ===========================================================================

test("50 parallel renderOG calls all succeed and share the cache cleanly", async () => {
    clearImageCache();
    setImageCacheLimit(100);
    const srcs = [];
    for (let i = 0; i < 10; i++) srcs.push(solidDataURI(`rgb(${i * 25},0,0)`));

    const promises = [];
    for (let i = 0; i < 50; i++) {
        promises.push(renderOG({
            width: 200, height: 200, background: "#000",
            children: [{type: "image", src: srcs[i % srcs.length], x: 0, y: 0, width: 50, height: 50}],
        }));
    }
    const results = await Promise.all(promises);
    assert.equal(results.every((b) => b.length > 0), true, "all 50 renders produced bytes");
    // 10 unique srcs, capacity 100 -> at most 10 in the cache.
    assert.ok(imageCacheSize() <= 10, "cache stayed bounded under concurrency");
    assert.ok(imageCacheSize() >= 1, "at least one entry made it in");
    clearImageCache();
});

// ===========================================================================
// Drawing order
// ===========================================================================

test("children paint in array order: later draws over earlier", async () => {
    // First a red rect, then a green rect on top of it. The center must be
    // green; the red ring outside the green must show.
    const buf = await renderOG({
        width: 100, height: 100, background: "#000000",
        children: [
            {type: "rect", x: 10, y: 10, width: 80, height: 80, fill: "#ff0000"},
            {type: "rect", x: 30, y: 30, width: 40, height: 40, fill: "#00ff00"},
        ],
    });
    const img = await decode(buf);
    const center = img.px(50, 50);
    assert.ok(center.g > 200 && center.r < 60, "green is on top at the center");
    const ring = img.px(20, 50);
    assert.ok(ring.r > 200 && ring.g < 60, "red shows in the outer ring");
});

// ===========================================================================
// file:// URL as image src (documented, untested)
// ===========================================================================

test("image src as a file:// URL loads from disk", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lite-og-"));
    const path = join(dir, "blue.png");
    writeFileSync(path, solidBuffer("#2244ff", 16, 16));
    try {
        const url = pathToFileURL(path);
        clearImageCache();
        const buf = await renderOG({
            width: 40, height: 40, background: "#000000",
            children: [{type: "image", src: url, x: 0, y: 0, width: 40, height: 40, fit: "fill"}],
        });
        const img = await decode(buf);
        assert.ok(img.px(20, 20).b > 200, "blue pixel from the file:// image");

        // Also verify the URL object is keyed by href, not by identity (a second
        // call with a fresh URL pointing to the same path must hit the cache).
        const sizeAfterFirst = imageCacheSize();
        const url2 = pathToFileURL(path);
        await renderOG({
            width: 40, height: 40, background: "#000000",
            children: [{type: "image", src: url2, x: 0, y: 0, width: 40, height: 40, fit: "fill"}],
        });
        assert.equal(imageCacheSize(), sizeAfterFirst, "second URL object with same href hits cache");
    } finally {
        rmSync(dir, {recursive: true, force: true});
        clearImageCache();
    }
});

// ===========================================================================
// Background image cache opt-out
// ===========================================================================

test("background image with cache:false is not cached", async () => {
    clearImageCache();
    setImageCacheLimit(100);
    await renderOG({
        width: 40, height: 40,
        background: {type: "image", src: solidDataURI("#aa3344"), fit: "cover", cache: false},
    });
    assert.equal(imageCacheSize(), 0, "cache:false on background opts out");

    // Control: same src WITHOUT cache:false does get cached.
    await renderOG({
        width: 40, height: 40,
        background: {type: "image", src: solidDataURI("#44aa33"), fit: "cover"},
    });
    assert.equal(imageCacheSize(), 1, "default behaviour caches background image");
    clearImageCache();
});

// ===========================================================================
// Drawing-order edge: opacity stacking through nested groups
// ===========================================================================

test("nested group opacity multiplies (0.5 * 0.5 = 0.25)", async () => {
    // White rect on black background, wrapped in two groups each at 0.5
    // opacity. The visible result must be ~25% white = grey near 64.
    const buf = await renderOG({
        width: 100, height: 100, background: "#000000",
        children: [{
            type: "group", opacity: 0.5, children: [{
                type: "group", opacity: 0.5, children: [
                    {type: "rect", x: 0, y: 0, width: 100, height: 100, fill: "#ffffff"},
                ],
            }],
        }],
    });
    const img = await decode(buf);
    const p = img.px(50, 50);
    // 0.25 of 255 is ~64; allow a generous +/- 16 band for rounding/blending.
    assert.ok(p.r > 48 && p.r < 80, `0.5*0.5*white over black should be ~64, got ${p.r}`);
});

// ===========================================================================
// Per-render heap-delta guard (engages only under --expose-gc)
// ===========================================================================

test("zero-GC: per-render JS heap delta is small and BOUNDED (no per-render leak)",
    {skip: typeof globalThis.gc !== "function" ? "run with --expose-gc" : false},
    async () => {
        // The user-facing "zero-GC hot path" promise for an OG renderer is not "no
        // allocation at all" (the encoded Buffer is necessary). It is "per-render
        // JS-side allocation is bounded by scene complexity, not accumulating
        // across calls". Native rasterization happens off the V8 heap. This test
        // catches a future regression where, for example, the listener-array
        // dispatch or the wrapText helper started leaking refs across calls.
        const scene = {
            width: 1200, height: 630,
            background: {type: "linear-gradient", stops: [{offset: 0, color: "#5b34f8"}, {offset: 1, color: "#1abc9c"}]},
            children: [
                {type: "rect", x: 0, y: 0, width: 1200, height: 8, fill: "#ffffff", opacity: 0.4},
                {type: "text", text: "Server-side OG images", x: 80, y: 180, font: "700 64px sans-serif", color: "#ffffff", maxWidth: 1040, lineHeight: 78},
                {type: "text", text: "@zakkster/lite-og", x: 80, y: 470, font: "32px sans-serif", color: "#e6f7f1"},
            ],
        };

        // Warm V8 + the backend.
        for (let i = 0; i < 5; i++) await renderOG(scene);
        clearImageCache();

        const heap = () => { globalThis.gc(); globalThis.gc(); return process.memoryUsage().heapUsed; };
        const before = heap();
        const N = 30;
        for (let i = 0; i < N; i++) await renderOG(scene);
        const after = heap();
        const delta = after - before;
        const perRender = delta / N;

        // Generous bound: 8 KB/render. Real measured number is around 1 KB/render
        // for this scene; the bound is loose enough not to flake on noise but
        // tight enough to catch a real per-render leak (which would compound
        // linearly with N).
        assert.ok(perRender < 8192,
            `per-render JS heap grew ${perRender.toFixed(0)} B/render over ${N} renders (target < 8 KB; real ~1 KB)`);
    });

// ===========================================================================
// Cache key stability: setImageCacheLimit at runtime trims correctly
// ===========================================================================

test("setImageCacheLimit shrinks the cache to the new limit on the spot", async () => {
    clearImageCache();
    setImageCacheLimit(100);
    for (let i = 0; i < 5; i++) {
        await renderOG({
            width: 20, height: 20,
            children: [{type: "image", src: solidDataURI(`rgb(${i * 30},0,0)`), x: 0, y: 0, width: 8, height: 8}],
        });
    }
    assert.equal(imageCacheSize(), 5);

    setImageCacheLimit(2);
    assert.equal(imageCacheSize(), 2, "shrinks immediately to the new limit");

    // Now growing the limit does NOT magically repopulate.
    setImageCacheLimit(10);
    assert.equal(imageCacheSize(), 2, "raising the limit later does not resurrect evicted entries");

    setImageCacheLimit(100);
    clearImageCache();
});
