import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderOG, loadFont, listFonts, clearImageCache, imageCacheSize, setImageCacheLimit, OGError } from "../Og.js";
import { decode, RGB, fixture, solidDataURI, solidBuffer } from "./helpers.mjs";

const BG = RGB(0, 0, 0);

test("loadFont from a path registers the family", async () => {
    await loadFont("Test Sans Path", fixture("TestSans.ttf"));
    const fams = await listFonts();
    assert.ok(fams.includes("Test Sans Path"), "registered family appears in listFonts()");
});

test("loadFont from bytes registers the family", async () => {
    const bytes = readFileSync(fixture("TestSans.ttf"));
    await loadFont("Test Sans Bytes", bytes);
    const fams = await listFonts();
    assert.ok(fams.includes("Test Sans Bytes"), "buffer-registered family appears");
});

test("text renders with a loaded custom family", async () => {
    await loadFont("Test Sans Render", fixture("TestSans.ttf"));
    const img = await decode(await renderOG({
        width: 400, height: 120, background: "#000000",
        children: [{ type: "text", text: "Custom font", x: 20, y: 40, font: '40px "Test Sans Render"', color: "#ffffff" }],
    }));
    assert.ok(img.ink(20, 35, 360, 60, BG) > 150, "text drawn with the loaded family");
});

test("loadFont rejects a missing file with font_load_failed", async () => {
    await assert.rejects(loadFont("Nope", "/no/such/font.ttf"), (e) => e instanceof OGError && e.code === "font_load_failed");
});

test("loadFont rejects a bad family argument", async () => {
    await assert.rejects(loadFont("", fixture("TestSans.ttf")), (e) => e instanceof OGError && e.code === "font_load_failed");
    await assert.rejects(loadFont(null, fixture("TestSans.ttf")), (e) => e.code === "font_load_failed");
});

test("the same image src is cached after first render", async () => {
    clearImageCache(); setImageCacheLimit(100);
    const src = solidDataURI("#2244ff");
    const scene = { width: 20, height: 20, children: [{ type: "image", src, x: 0, y: 0, width: 8, height: 8 }] };
    await renderOG(scene);
    assert.equal(imageCacheSize(), 1, "cached after first use");
    await renderOG(scene);
    assert.equal(imageCacheSize(), 1, "still one entry on reuse (cache hit)");
});

test("the cache is bounded and evicts LRU at the limit", async () => {
    clearImageCache(); setImageCacheLimit(2);
    for (const c of ["#100000", "#200000", "#300000", "#400000"]) {
        await renderOG({ width: 20, height: 20, children: [{ type: "image", src: solidDataURI(c), x: 0, y: 0, width: 8, height: 8 }] });
    }
    assert.equal(imageCacheSize(), 2, "never exceeds the limit despite four distinct images");
    setImageCacheLimit(100);
});

test("lowering the limit trims the cache immediately", async () => {
    clearImageCache(); setImageCacheLimit(100);
    for (const c of ["#010101", "#020202", "#030303"]) {
        await renderOG({ width: 20, height: 20, children: [{ type: "image", src: solidDataURI(c), x: 0, y: 0, width: 8, height: 8 }] });
    }
    assert.equal(imageCacheSize(), 3);
    setImageCacheLimit(1);
    assert.equal(imageCacheSize(), 1, "trimmed down to the new limit");
    setImageCacheLimit(100);
});

test("buffer sources and cache:false are not cached", async () => {
    clearImageCache(); setImageCacheLimit(100);
    await renderOG({ width: 20, height: 20, children: [{ type: "image", src: solidBuffer("#2244ff"), x: 0, y: 0, width: 8, height: 8 }] });
    assert.equal(imageCacheSize(), 0, "Buffer src not cached (caller owns the bytes)");
    await renderOG({ width: 20, height: 20, children: [{ type: "image", src: solidDataURI("#33aa33"), x: 0, y: 0, width: 8, height: 8, cache: false }] });
    assert.equal(imageCacheSize(), 0, "cache:false opts out");
});

test("setImageCacheLimit(0) disables caching", async () => {
    clearImageCache(); setImageCacheLimit(0);
    await renderOG({ width: 20, height: 20, children: [{ type: "image", src: solidDataURI("#2244ff"), x: 0, y: 0, width: 8, height: 8 }] });
    assert.equal(imageCacheSize(), 0, "nothing cached when the limit is 0");
    setImageCacheLimit(100);
});

test("a failed image load rejects with image_load_failed", async () => {
    await assert.rejects(
        renderOG({ width: 20, height: 20, children: [{ type: "image", src: "/definitely/not/here.png", x: 0, y: 0, cache: false }] }),
        (e) => e instanceof OGError && e.code === "image_load_failed",
    );
});

test("setImageCacheLimit validates its argument", async () => {
    assert.throws(() => setImageCacheLimit(-1), (e) => e instanceof OGError && e.code === "invalid_scene");
    setImageCacheLimit(100);
});
