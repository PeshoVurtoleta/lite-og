import { test } from "node:test";
import assert from "node:assert/strict";
import { renderOG } from "../Og.js";
import { decode, RGB } from "./helpers.mjs";

const BG = RGB(0, 0, 0);
const txt = (node, w = 600, h = 300) => renderOG({ width: w, height: h, background: "#000000", children: [node] });

test("single line of text renders ink near its position", async () => {
    const img = await decode(await txt({ type: "text", text: "Hello world", x: 40, y: 100, font: "48px sans-serif", color: "#ffffff" }));
    assert.ok(img.ink(40, 95, 400, 60, BG) > 200, "ink in the text region");
    assert.deepEqual([img.px(40, 250).r, img.px(40, 250).g, img.px(40, 250).b], [0, 0, 0], "nothing far below the text");
});

test("text is drawn in the requested color", async () => {
    const img = await decode(await txt({ type: "text", text: "RED", x: 40, y: 100, font: "120px sans-serif", color: "#ff0000" }));
    assert.ok(img.near(40, 90, 400, 130, RGB(255, 0, 0), 80) > 100, "red glyph pixels present");
});

test("maxWidth wraps text onto multiple lines", async () => {
    const long = "the quick brown fox jumps over the lazy dog again and again";
    const wrapped = await decode(await txt({ type: "text", text: long, x: 20, y: 20, font: "32px sans-serif", color: "#ffffff", maxWidth: 200, lineHeight: 40 }));
    const single = await decode(await txt({ type: "text", text: long, x: 20, y: 20, font: "32px sans-serif", color: "#ffffff", lineHeight: 40 }));
    // line 3 lives around y = 20 + 2*40 = 100
    assert.ok(wrapped.ink(20, 100, 220, 36, BG) > 80, "wrapped text reaches the third line band");
    assert.equal(single.ink(20, 100, 560, 36, BG), 0, "single (unwrapped) line never reaches that band");
});

test("explicit newlines create separate lines", async () => {
    const img = await decode(await txt({ type: "text", text: "AAA\nBBB", x: 20, y: 20, font: "40px sans-serif", color: "#ffffff", lineHeight: 60 }));
    assert.ok(img.ink(20, 20, 200, 50, BG) > 50, "line 1 has ink");
    assert.ok(img.ink(20, 80, 200, 50, BG) > 50, "line 2 (after newline) has ink");
});

test("align center shifts text right of a left-aligned baseline", async () => {
    const base = { text: "Hi", x: 0, y: 100, font: "60px sans-serif", color: "#ffffff", maxWidth: 600 };
    const left = await decode(await txt({ type: "text", ...base, align: "left" }));
    const center = await decode(await txt({ type: "text", ...base, align: "center" }));
    const leftEdgeLeft = left.ink(0, 95, 120, 70, BG);
    const leftEdgeCenter = center.ink(0, 95, 120, 70, BG);
    assert.ok(leftEdgeLeft > leftEdgeCenter, `left-aligned has more ink at the left edge (${leftEdgeLeft} vs ${leftEdgeCenter})`);
    assert.ok(center.ink(250, 95, 120, 70, BG) > 50, "centered text has ink near the middle");
});

test("align right places text at the right of the box", async () => {
    const img = await decode(await txt({ type: "text", text: "Hi", x: 0, y: 100, font: "60px sans-serif", color: "#ffffff", maxWidth: 600, align: "right" }));
    assert.ok(img.ink(480, 95, 120, 70, BG) > 50, "ink near the right edge of the box");
    assert.equal(img.ink(0, 95, 100, 70, BG), 0, "no ink at the far left");
});

test("lineHeight controls vertical spacing between lines", async () => {
    const tight = await decode(await txt({ type: "text", text: "A\nB", x: 20, y: 20, font: "30px sans-serif", color: "#ffffff", lineHeight: 30 }));
    const loose = await decode(await txt({ type: "text", text: "A\nB", x: 20, y: 20, font: "30px sans-serif", color: "#ffffff", lineHeight: 90 }));
    // band around y=100: only the loose layout's 2nd line reaches it
    assert.equal(tight.ink(20, 95, 120, 40, BG), 0, "tight spacing keeps line 2 well above y=100");
    assert.ok(loose.ink(20, 95, 120, 40, BG) > 30, "loose spacing pushes line 2 down to ~y=110");
});

test("an overlong single word does not crash and still renders", async () => {
    const img = await decode(await txt({ type: "text", text: "supercalifragilisticexpialidocious", x: 10, y: 100, font: "40px sans-serif", color: "#ffffff", maxWidth: 80 }));
    assert.ok(img.ink(0, 95, 600, 50, BG) > 100, "overflowing word still draws");
});
