import { test } from "node:test";
import assert from "node:assert/strict";
import { renderOG, OGError } from "../Og.js";
import { decode, RGB, solidDataURI } from "./helpers.mjs";

test("solid color background fills the whole canvas", async () => {
    const buf = await renderOG({ width: 100, height: 60, background: "#5fe39f" });
    const img = await decode(buf);
    for (const [x, y] of [[1, 1], [98, 1], [50, 30], [1, 58], [98, 58]]) {
        const p = img.px(x, y);
        assert.ok(p.g > 200 && p.r < 150, `green at (${x},${y})`);
    }
});

test("linear gradient defaults to left-to-right", async () => {
    const buf = await renderOG({ width: 300, height: 80, background: { type: "linear-gradient", stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#ffffff" }] } });
    const img = await decode(buf);
    const l = img.px(4, 40).r, m = img.px(150, 40).r, r = img.px(296, 40).r;
    assert.ok(l < m && m < r, `monotonic L->R (${l} < ${m} < ${r})`);
    assert.ok(l < 60 && r > 200);
});

test("linear gradient angle 90 runs top-to-bottom", async () => {
    const buf = await renderOG({ width: 80, height: 300, background: { type: "linear-gradient", angle: 90, stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#ffffff" }] } });
    const img = await decode(buf);
    const top = img.px(40, 4).r, bot = img.px(40, 296).r;
    assert.ok(top < 60 && bot > 200, `top dark, bottom light (${top}, ${bot})`);
});

test("radial gradient is brightest at center", async () => {
    const buf = await renderOG({ width: 200, height: 200, background: { type: "radial-gradient", stops: [{ offset: 0, color: "#ffffff" }, { offset: 1, color: "#000000" }] } });
    const img = await decode(buf);
    const center = img.px(100, 100).r, corner = img.px(4, 4).r;
    assert.ok(center > corner + 100, `center brighter than corner (${center} vs ${corner})`);
});

test("image background fills the canvas (cover)", async () => {
    const buf = await renderOG({ width: 120, height: 120, background: { type: "image", src: solidDataURI("#2244ff", 8, 8), fit: "cover" } });
    const img = await decode(buf);
    const p = img.px(60, 60);
    assert.ok(p.b > 200 && p.r < 80, "blue image fills background");
    const c = img.px(2, 2);
    assert.ok(c.b > 200, "covers corners too");
});

test("gradient with no stops rejects", async () => {
    await assert.rejects(renderOG({ width: 10, height: 10, background: { type: "linear-gradient", stops: [] } }), (e) => e instanceof OGError && e.code === "invalid_scene");
});

test("unknown background type rejects", async () => {
    await assert.rejects(renderOG({ width: 10, height: 10, background: { type: "plaid", stops: [] } }), (e) => e.code === "invalid_scene");
});

test("image background with a missing src rejects", async () => {
    await assert.rejects(renderOG({ width: 10, height: 10, background: { type: "image" } }), (e) => e.code === "invalid_scene");
});
