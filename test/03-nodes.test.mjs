import { test } from "node:test";
import assert from "node:assert/strict";
import { renderOG, OGError } from "../Og.js";
import { decode, RGB, solidDataURI, halfHalfDataURI } from "./helpers.mjs";

const BG = RGB(0, 0, 0);
const onBlack = (children, w = 200, h = 200) => renderOG({ width: w, height: h, background: "#000000", children });

test("rect fills its box", async () => {
    const img = await decode(await onBlack([{ type: "rect", x: 40, y: 40, width: 120, height: 120, fill: "#5fe39f" }]));
    const inside = img.px(100, 100);
    assert.ok(inside.g > 200 && inside.r < 150, "fill at center");
    const outside = img.px(10, 10);
    assert.deepEqual([outside.r, outside.g, outside.b], [0, 0, 0], "background outside the rect");
});

test("rounded rect clips its corners", async () => {
    const img = await decode(await onBlack([{ type: "rect", x: 20, y: 20, width: 160, height: 160, fill: "#ffffff", radius: 40 }]));
    assert.deepEqual([img.px(22, 22).r, img.px(22, 22).g, img.px(22, 22).b], [0, 0, 0], "corner is cut (still background)");
    assert.ok(img.px(100, 100).r > 200, "center is filled");
});

test("rect stroke draws an outline", async () => {
    const img = await decode(await onBlack([{ type: "rect", x: 50, y: 50, width: 100, height: 100, stroke: "#f5b942", strokeWidth: 6 }]));
    assert.ok(img.ink(50, 50, 100, 6, BG) > 50, "top edge has stroke ink");
    assert.deepEqual([img.px(100, 100).r, img.px(100, 100).g, img.px(100, 100).b], [0, 0, 0], "interior unfilled");
});

test("rect opacity blends with the background", async () => {
    const img = await decode(await onBlack([{ type: "rect", x: 0, y: 0, width: 200, height: 200, fill: "#ffffff", opacity: 0.5 }]));
    const p = img.px(100, 100);
    assert.ok(p.r > 100 && p.r < 200, `half-opacity white over black is grey (got ${p.r})`);
});

test("image fit cover crops to fill the box", async () => {
    // a 40x20 half-red/half-blue image into a 100x100 box: cover scales to fill and crops
    const img = await decode(await onBlack([{ type: "image", src: halfHalfDataURI(), x: 0, y: 0, width: 100, height: 100, fit: "cover" }]));
    assert.deepEqual([img.px(0, 0).r > 200, img.px(99, 99).b > 200], [true, true], "fills entire box (no background showing at corners)");
});

test("image fit contain letterboxes (background shows around)", async () => {
    // wide image into a tall box with contain -> top/bottom remain background
    const img = await decode(await onBlack([{ type: "image", src: halfHalfDataURI(40, 8), x: 0, y: 0, width: 100, height: 100, fit: "contain" }]));
    assert.deepEqual([img.px(50, 2).r, img.px(50, 2).g, img.px(50, 2).b], [0, 0, 0], "letterbox at top is background");
    assert.ok(img.ink(0, 40, 100, 20, BG) > 100, "image present in the vertical middle band");
});

test("image without width/height uses natural size", async () => {
    const img = await decode(await onBlack([{ type: "image", src: solidDataURI("#2244ff", 16, 16), x: 10, y: 10 }]));
    assert.ok(img.px(18, 18).b > 200, "drawn at natural 16x16");
    assert.deepEqual([img.px(40, 40).r, img.px(40, 40).g, img.px(40, 40).b], [0, 0, 0], "nothing beyond natural size");
});

test("rounded image clips corners", async () => {
    const img = await decode(await onBlack([{ type: "image", src: solidDataURI("#2244ff", 8, 8), x: 20, y: 20, width: 160, height: 160, fit: "fill", radius: 60 }]));
    assert.deepEqual([img.px(22, 22).r, img.px(22, 22).g, img.px(22, 22).b], [0, 0, 0], "corner clipped");
    assert.ok(img.px(100, 100).b > 200, "center filled by image");
});

test("line draws between its endpoints", async () => {
    const img = await decode(await onBlack([{ type: "line", x1: 10, y1: 100, x2: 190, y2: 100, stroke: "#f5b942", strokeWidth: 4 }]));
    assert.ok(img.ink(10, 96, 180, 8, BG) > 100, "ink along the line band");
    assert.deepEqual([img.px(100, 30).r, img.px(100, 30).g, img.px(100, 30).b], [0, 0, 0], "nothing away from the line");
});

test("group translates its children", async () => {
    const img = await decode(await onBlack([{ type: "group", x: 100, y: 100, children: [{ type: "rect", x: 0, y: 0, width: 40, height: 40, fill: "#ff0000" }] }]));
    assert.ok(img.px(120, 120).r > 200, "child appears at the translated position");
    assert.deepEqual([img.px(20, 20).r, img.px(20, 20).g, img.px(20, 20).b], [0, 0, 0], "nothing at the un-translated origin");
});

test("group opacity multiplies with child opacity", async () => {
    // group 0.5 * child rect white -> grey; nested via globalAlpha multiply
    const img = await decode(await onBlack([{ type: "group", x: 0, y: 0, opacity: 0.5, children: [{ type: "rect", x: 0, y: 0, width: 200, height: 200, fill: "#ffffff" }] }]));
    const p = img.px(100, 100);
    assert.ok(p.r > 100 && p.r < 200, `group opacity applied (got ${p.r})`);
});

test("unknown node type rejects with unsupported_node", async () => {
    await assert.rejects(onBlack([{ type: "doughnut", x: 0, y: 0 }]), (e) => e instanceof OGError && e.code === "unsupported_node");
    await assert.rejects(onBlack(["not an object"]), (e) => e.code === "unsupported_node");
});

test("nodes missing required fields reject with invalid_scene", async () => {
    await assert.rejects(onBlack([{ type: "rect", x: 0, y: 0, width: 10 }]), (e) => e.code === "invalid_scene");
    await assert.rejects(onBlack([{ type: "text", x: 0, y: 0 }]), (e) => e.code === "invalid_scene");
    await assert.rejects(onBlack([{ type: "image", x: 0, y: 0 }]), (e) => e.code === "invalid_scene");
});
