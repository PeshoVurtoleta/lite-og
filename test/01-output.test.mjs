import { test } from "node:test";
import assert from "node:assert/strict";
import { renderOG, OGError } from "../Og.js";
import { decode, isPng, isJpeg, isWebp, RGB } from "./helpers.mjs";

test("renders a valid PNG of the requested size", async () => {
    const buf = await renderOG({ width: 320, height: 180, background: "#000000" });
    assert.ok(isPng(buf), "PNG magic bytes");
    const img = await decode(buf);
    assert.equal(img.W, 320);
    assert.equal(img.H, 180);
});

test("no background leaves transparent pixels", async () => {
    const buf = await renderOG({ width: 50, height: 50 });
    const img = await decode(buf);
    assert.equal(img.px(25, 25).a, 0, "fully transparent where nothing is drawn");
});

test("scale multiplies output resolution but not logical coordinates", async () => {
    const buf = await renderOG({ width: 200, height: 100, scale: 2, background: "#123456" });
    const img = await decode(buf);
    assert.equal(img.W, 400);
    assert.equal(img.H, 200);
    // logical coordinate (10,10) maps to device (20,20); both inside the fill
    assert.deepEqual([img.px(20, 20).r, img.px(20, 20).g, img.px(20, 20).b], [18, 52, 86]);
});

test("format jpeg produces JPEG bytes", async () => {
    const buf = await renderOG({ width: 100, height: 100, background: "#abcdef", format: "jpeg" });
    assert.ok(isJpeg(buf), "JPEG magic bytes");
});

test("format webp produces WebP bytes", async () => {
    const buf = await renderOG({ width: 100, height: 100, background: "#abcdef", format: "webp" });
    assert.ok(isWebp(buf), "WebP magic bytes");
});

test("jpeg quality scales file size (0..1)", async () => {
    const scene = {
        width: 256, height: 256,
        background: { type: "linear-gradient", stops: [{ offset: 0, color: "#5b34f8" }, { offset: 1, color: "#1abc9c" }] },
        children: [{ type: "text", text: "OG card", x: 30, y: 100, font: "60px sans-serif", color: "#ffffff" }],
        format: "jpeg",
    };
    const lo = await renderOG({ ...scene, quality: 0.1 });
    const hi = await renderOG({ ...scene, quality: 0.95 });
    assert.ok(hi.length > lo.length, `higher quality is larger (lo=${lo.length}, hi=${hi.length})`);
});

test("invalid dimensions reject with invalid_scene", async () => {
    await assert.rejects(renderOG({ width: 0, height: 100 }), (e) => e instanceof OGError && e.code === "invalid_scene");
    await assert.rejects(renderOG({ width: 100, height: -5 }), (e) => e.code === "invalid_scene");
    await assert.rejects(renderOG({ width: "x", height: 100 }), (e) => e.code === "invalid_scene");
});

test("non-object scene and bad options reject", async () => {
    await assert.rejects(renderOG(null), (e) => e instanceof OGError && e.code === "invalid_scene");
    await assert.rejects(renderOG({ width: 10, height: 10, format: "gif" }), (e) => e.code === "invalid_scene");
    await assert.rejects(renderOG({ width: 10, height: 10, scale: 0 }), (e) => e.code === "invalid_scene");
    await assert.rejects(renderOG({ width: 10, height: 10, children: "nope" }), (e) => e.code === "invalid_scene");
});
