/**
 * Test suite for @zakkster/lite-og v1.1
 * Run with: node --test test/*.test.mjs
 *
 * Render tests need @napi-rs/canvas (peer dep) and are skipped without it.
 * The text-layout helpers (wrapText, wrapRichText, truncate...) are exercised
 * through renderOG, so full coverage needs the canvas backend. Version, cache,
 * and validation tests run pure-JS with no backend.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    VERSION,
    renderOG,
    OGError,
    loadFont,
    clearImageCache,
    imageCacheSize,
    setImageCacheLimit,
} from "../Og.js";

const hasCanvas = await import("@napi-rs/canvas").then(() => true).catch(() => false);

if (!hasCanvas) {
    console.warn("[warn] @napi-rs/canvas not installed -- render tests will be skipped.");
    console.warn("       Install with: npm install @napi-rs/canvas");
}

const card = (overrides = {}) => ({
    width: 1200,
    height: 630,
    background: "#0b0e14",
    children: [
        {
            type: "text",
            text: "Hello lite-og v1.1",
            x: 100,
            y: 200,
            font: "48px sans-serif",
            color: "#fff",
            maxWidth: 1000,
            ...overrides
        }
    ]
});

describe("version", () => {
    it("VERSION matches the 1.1.0 line", () => {
        assert.equal(VERSION, "1.1.0");
    });
});

describe("lite-og v1.1 basic rendering", { skip: !hasCanvas }, () => {
    it("renders a minimal PNG", async () => {
        const buf = await renderOG(card());
        assert.ok(Buffer.isBuffer(buf));
        assert.ok(buf.length > 1000);
        assert.ok(buf[0] === 0x89 && buf[1] === 0x50); // PNG signature
    });

    it("supports JPEG and WebP output", async () => {
        const jpeg = await renderOG({ ...card(), format: "jpeg", quality: 0.8 });
        assert.ok(jpeg[0] === 0xff && jpeg[1] === 0xd8);

        const webp = await renderOG({ ...card(), format: "webp", quality: 0.8 });
        assert.ok(Buffer.isBuffer(webp));
    });

    it("respects scale (hi-DPI)", async () => {
        const buf1 = await renderOG(card());
        const buf2 = await renderOG({ ...card(), scale: 2 });
        assert.ok(buf2.length > buf1.length * 1.5); // much larger output
    });
});

describe("v1.1 text robustness", { skip: !hasCanvas }, () => {
    it("handles maxLines + ellipsis truncation", async () => {
        const longText = "This is a very long title that should wrap multiple times and then be truncated by maxLines with an ellipsis at the end of the last visible line so the card stays clean.";
        const buf = await renderOG({
            ...card(),
            children: [{
                type: "text",
                text: longText,
                x: 80,
                y: 150,
                font: "36px sans-serif",
                color: "#fff",
                maxWidth: 1040,
                maxLines: 2,
                lineHeight: 48
            }]
        });
        assert.ok(Buffer.isBuffer(buf));
        // We can't easily inspect pixels here, but at least it doesn't throw
    });

    it("performs character-level fallback break on long words", async () => {
        const longWord = "SupercalifragilisticexpialidociousTitleThatWouldOverflowWithoutCharBreak";
        const buf = await renderOG({
            ...card(),
            children: [{
                type: "text",
                text: longWord,
                x: 80,
                y: 200,
                font: "42px sans-serif",
                color: "#fff",
                maxWidth: 900,
                maxLines: 3
            }]
        });
        assert.ok(Buffer.isBuffer(buf));
    });

    it("supports rich text spans with per-span color/font and wrapping", async () => {
        const buf = await renderOG({
            ...card(),
            children: [{
                type: "text",
                x: 80,
                y: 180,
                maxWidth: 1040,
                maxLines: 2,
                font: "40px sans-serif",
                color: "#ffffff",
                spans: [
                    { text: "Build " },
                    { text: "beautiful", color: "#ffd700", font: "bold 44px sans-serif" },
                    { text: " OG images " },
                    { text: "without WASM", color: "#67e8f9" }
                ]
            }]
        });
        assert.ok(Buffer.isBuffer(buf));
    });

    it("rich text + maxLines + long content works together", async () => {
        const buf = await renderOG({
            width: 1200,
            height: 630,
            background: "#111",
            children: [{
                type: "text",
                x: 60,
                y: 120,
                maxWidth: 1080,
                maxLines: 3,
                font: "32px sans-serif",
                color: "#ddd",
                spans: [
                    { text: "This rich text example demonstrates v1.1 features: spans wrap as one flow, " },
                    { text: "maxLines truncates with ellipsis", color: "#f0abfc", font: "bold 32px sans-serif" },
                    { text: ", and verylongunbreakablewordshere get character-broken safely so nothing overflows the card bounds." }
                ]
            }]
        });
        assert.ok(Buffer.isBuffer(buf));
    });
});

describe("Error handling", () => {
    it("throws OGError on invalid scene", async () => {
        await assert.rejects(
            () => renderOG({ width: 0, height: 100 }),
            (err) => err instanceof OGError && err.code === "invalid_scene"
        );
    });

    it("throws on missing text or spans", async () => {
        await assert.rejects(
            () => renderOG({
                width: 1200, height: 630,
                children: [{ type: "text", x: 10, y: 10 }]
            }),
            (err) => err instanceof OGError && err.code === "invalid_scene"
        );
    });

    it("loadFont rejects an unreadable source with font_load_failed", { skip: !hasCanvas }, async () => {
        await assert.rejects(
            () => loadFont("Nope", "/definitely/not/a/real/font/file.ttf"),
            (err) => err instanceof OGError && err.code === "font_load_failed"
        );
    });
});

describe("Image cache controls (pure JS, no backend)", () => {
    it("clearImageCache empties and imageCacheSize reports 0", () => {
        clearImageCache();
        assert.equal(imageCacheSize(), 0);
    });

    it("setImageCacheLimit(0) disables caching without throwing", () => {
        assert.doesNotThrow(() => setImageCacheLimit(0));
        assert.equal(imageCacheSize(), 0);
    });

    it("setImageCacheLimit rejects invalid input with OGError", () => {
        assert.throws(
            () => setImageCacheLimit(-1),
            (err) => err instanceof OGError && err.code === "invalid_scene"
        );
        assert.throws(
            () => setImageCacheLimit(Number.NaN),
            (err) => err instanceof OGError && err.code === "invalid_scene"
        );
        // restore a sane default for any later consumers
        setImageCacheLimit(100);
    });
});
