// lite-og // OG card composer -- controller.
// Drives the REAL Og.js renderer (imported below) from instrument controls.
// The browser supplies the canvas/image/font backend via the import-map shims,
// exactly where @napi-rs/canvas plugs in on the server.

import {renderOG, OGError, setImageCacheLimit, imageCacheSize, clearImageCache, loadFont, listFonts} from "../Og.js";
import {useTarget} from "./canvas-shim.js";

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAD = 64;

/* ── sample assets (generated as data URIs, fully offline) ───────────────── */
function makeURI(w, h, draw) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d"), w, h);
    return c.toDataURL("image/png");
}

function makeAvatar(hue) {
    return makeURI(128, 128, (x, w, h) => {
        const g = x.createRadialGradient(w * 0.38, h * 0.34, 6, w * 0.5, h * 0.5, w * 0.62);
        g.addColorStop(0, `hsl(${hue} 90% 70%)`);
        g.addColorStop(1, `hsl(${(hue + 40) % 360} 70% 42%)`);
        x.fillStyle = g;
        x.beginPath();
        x.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2);
        x.fill();
        x.fillStyle = "rgba(255,255,255,.85)";
        x.beginPath();
        x.arc(w / 2, h * 0.42, w * 0.16, 0, Math.PI * 2);
        x.fill();
        x.beginPath();
        x.arc(w / 2, h * 0.92, w * 0.30, Math.PI, 0);
        x.fill();
    });
}

const ASSET = {
    // wide 2:1 tile so cover/contain/fill look clearly different
    logo: makeURI(240, 120, (x, w, h) => {
        const g = x.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, "#0e3b2e");
        g.addColorStop(1, "#0a2740");
        x.fillStyle = g;
        x.fillRect(0, 0, w, h);
        x.strokeStyle = "#5fe39f";
        x.lineWidth = 6;
        x.strokeRect(10, 10, w - 20, h - 20);
        x.fillStyle = "#5fe39f";
        x.font = '800 58px "JetBrains Mono", monospace';
        x.textBaseline = "middle";
        x.fillText("OG", 30, h / 2 + 2);
        x.fillStyle = "#f5b942";
        x.fillRect(w - 46, 24, 22, 22);
    }),
    photo: makeURI(320, 200, (x, w, h) => {
        const g = x.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, "#3a2a6b");
        g.addColorStop(.5, "#1d6b6b");
        g.addColorStop(1, "#0e2a4a");
        x.fillStyle = g;
        x.fillRect(0, 0, w, h);
        x.fillStyle = "rgba(245,185,66,.5)";
        x.beginPath();
        x.moveTo(0, h);
        x.lineTo(w * .55, h * .25);
        x.lineTo(w * .8, h);
        x.fill();
        x.fillStyle = "rgba(95,227,159,.45)";
        x.beginPath();
        x.arc(w * .78, h * .3, 42, 0, Math.PI * 2);
        x.fill();
    }),
};
ASSET.avatar = makeAvatar(165);

/* ── small control framework ─────────────────────────────────────────────── */
function initSegs(onChange) {
    document.querySelectorAll(".seg[data-group]").forEach((seg) => {
        seg.addEventListener("click", (e) => {
            const b = e.target.closest("button");
            if (!b) return;
            seg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
            onChange(seg.dataset.group);
        });
    });
}

const segVal = (group) => {
    const seg = document.querySelector(`.seg[data-group="${group}"]`);
    const b = seg && seg.querySelector('button[aria-pressed="true"]');
    return b ? b.dataset.val : null;
};

function initToggles(onChange) {
    document.querySelectorAll('.tg[role="button"]').forEach((t) => {
        t.addEventListener("click", () => {
            t.setAttribute("aria-pressed", t.getAttribute("aria-pressed") === "true" ? "false" : "true");
            onChange(t.id);
        });
    });
}

const pressed = (id) => $(id).getAttribute("aria-pressed") === "true";

/* ── scene assembly (control state -> lite-og scene object) ──────────────── */
function dims() {
    return segVal("size").split("x").map(Number);
}

function buildScene() {
    const [W, H] = dims();
    const scale = +segVal("scale");
    const fmt = segVal("fmt");
    const scene = {width: W, height: H, scale, format: fmt};
    if (fmt !== "png") scene.quality = +$("quality").value / 100;

    const a = $("bg-a").value, b = $("bg-b").value, bt = segVal("bgtype");
    if (bt === "solid") scene.background = a;
    else if (bt === "linear") scene.background = {
        type: "linear-gradient",
        angle: +$("bg-angle").value,
        stops: [{offset: 0, color: a}, {offset: 1, color: b}]
    };
    else if (bt === "radial") scene.background = {
        type: "radial-gradient",
        stops: [{offset: 0, color: a}, {offset: 1, color: b}]
    };
    else scene.background = {type: "image", src: ASSET.photo, fit: segVal("bgfit")};

    const children = [];
    if (pressed("accent-on")) children.push({
        type: "rect",
        x: PAD,
        y: H - 92,
        width: Math.min(360, W - 2 * PAD),
        height: 6,
        fill: $("accent-color").value,
        opacity: +$("accent-op").value / 100,
        radius: 3
    });
    if (pressed("logo-on")) {
        const s = +$("logo-size").value;
        children.push({
            type: "image",
            src: ASSET.logo,
            x: PAD,
            y: PAD,
            width: s,
            height: s,
            fit: segVal("logofit"),
            radius: +$("logo-radius").value
        });
    }

    const tFont = segVal("titlefont"), tSize = +$("title-size").value;
    const lh = Math.round(tSize * 1.18);
    const titleY = pressed("logo-on") ? PAD + (+$("logo-size").value) + 46 : Math.round(H * 0.32);
    const effMaxW = Math.min(+$("title-maxw").value, W - PAD - 12);
    children.push({
        type: "text",
        text: $("title-text").value,
        x: PAD,
        y: titleY,
        font: `700 ${tSize}px "${tFont}"`,
        color: $("title-color").value,
        maxWidth: effMaxW,
        align: segVal("titlealign"),
        lineHeight: lh
    });
    scene._titleBox = {x: PAD, y: titleY, w: effMaxW, lh}; // for the guide overlay (not part of lite-og)

    if (pressed("sub-on")) children.push({
        type: "text",
        text: $("sub-text").value,
        x: PAD,
        y: H - 152,
        font: `500 ${+$("sub-size").value}px "${tFont}"`,
        color: $("sub-color").value
    });

    if (pressed("badge-on")) children.push({
        type: "group", x: +$("badge-x").value, y: +$("badge-y").value, children: [
            {type: "rect", x: 0, y: 0, width: 232, height: 84, fill: "rgba(8,12,16,.62)", radius: 42},
            {type: "image", src: ASSET.avatar, x: 8, y: 8, width: 68, height: 68, radius: 34},
            {type: "text", text: "verified", x: 92, y: 30, font: '600 26px "JetBrains Mono"', color: "#5fe39f"},
        ],
    });

    scene.children = children;
    return scene;
}

/* ── rendering ───────────────────────────────────────────────────────────── */
const view = $("view"), overlay = $("overlay");
let lastURL = null, lastErr = false;

async function render() {
    const scene = buildScene();
    const titleBox = scene._titleBox;
    delete scene._titleBox;
    useTarget(view);
    const t0 = performance.now();
    let buf;
    try {
        buf = await renderOG(scene);
        $("err").innerHTML = "";
        lastErr = false;
    } catch (e) {
        lastErr = true;
        const code = e instanceof OGError ? e.code : "error";
        $("err").innerHTML = `<b>OGError(${code})</b> -- ${e.message}`;
        return;
    }
    const ms = performance.now() - t0;

    const [W, H] = [scene.width, scene.height];
    $("m-dim").innerHTML = `${W}&#215;${H}`;
    $("m-out").innerHTML = `${W * scene.scale}&#215;${H * scene.scale}`;
    $("m-fmt").textContent = scene.format.toUpperCase();
    $("m-size").innerHTML = `${(buf.length / 1024).toFixed(1)} <small>KB</small>`;
    $("m-time").innerHTML = `${ms.toFixed(1)} <small>ms</small>`;
    $("st-time").textContent = `${ms.toFixed(1)} ms`;

    // download from the REAL encoded buffer
    if (lastURL) URL.revokeObjectURL(lastURL);
    const ext = scene.format === "jpeg" ? "jpg" : scene.format;
    lastURL = URL.createObjectURL(new Blob([buf], {type: `image/${scene.format}`}));
    const dl = $("download");
    dl.href = lastURL;
    dl.download = `og-card.${ext}`;

    drawGuides(scene, titleBox);
    renderJSON(scene);
    updateCache();
}

function drawGuides(scene, box) {
    overlay.width = scene.width;
    overlay.height = scene.height;
    const x = overlay.getContext("2d");
    x.clearRect(0, 0, scene.width, scene.height);
    if (!pressed("guides")) return;
    x.strokeStyle = "rgba(95,227,159,.55)";
    x.lineWidth = 2;
    x.setLineDash([10, 8]);
    x.strokeRect(1, 1, scene.width - 2, scene.height - 2);
    // title maxWidth box
    x.strokeStyle = "rgba(245,185,66,.9)";
    x.lineWidth = 2;
    x.setLineDash([7, 6]);
    const top = box.y - Math.round(box.lh * 0.15), bottom = box.y + box.lh * 3.4;
    x.beginPath();
    x.moveTo(box.x, top);
    x.lineTo(box.x, bottom);
    x.moveTo(box.x + box.w, top);
    x.lineTo(box.x + box.w, bottom);
    x.stroke();
    x.setLineDash([]);
    x.fillStyle = "rgba(245,185,66,.95)";
    x.font = '500 22px "JetBrains Mono", monospace';
    x.fillText(`maxWidth ${box.w}`, box.x + box.w + 10, top + 18);
    // baseline tick at title y
    x.strokeStyle = "rgba(95,227,159,.5)";
    x.beginPath();
    x.moveTo(box.x - 14, box.y);
    x.lineTo(box.x, box.y);
    x.stroke();
}

/* ── scene JSON view ─────────────────────────────────────────────────────── */
function renderJSON(scene) {
    const shown = JSON.stringify(scene, (k, v) => (typeof v === "string" && v.startsWith("data:")) ? v.slice(0, 24) + "...[" + v.length + "B]" : v, 2);
    $("scene-json").innerHTML = highlight(shown);
}

function highlight(json) {
    return json
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"([^"]+)":/g, '<span class="k">"$1"</span>:')
        .replace(/: "([^"]*)"/g, ': <span class="s">"$1"</span>')
        .replace(/: (-?\d+\.?\d*)/g, ': <span class="n">$1</span>')
        .replace(/: (true|false)/g, ': <span class="b">$1</span>');
}

/* ── bounded-cache instrument ────────────────────────────────────────────── */
const gauge = $("cache-gauge");

function curLimit() {
    return +$("cache-limit").value;
}

function updateCache() {
    const size = imageCacheSize(), limit = curLimit();
    $("cache-count").textContent = `${size} / ${limit}`;
    const cells = Math.max(limit, 1);
    if (gauge.childElementCount !== cells) {
        gauge.innerHTML = "";
        for (let i = 0; i < cells; i++) gauge.appendChild(document.createElement("i"));
    }
    [...gauge.children].forEach((el, i) => {
        el.className = i < size ? "on" : "";
    });
}

async function stress() {
    const btn = $("cache-stress");
    btn.disabled = true;
    const N = 24;
    for (let i = 0; i < N; i++) {
        const uri = makeAvatar((i * 15 + 20) % 360); // distinct hue -> distinct src -> distinct cache key
        try {
            await renderOG({
                width: 64,
                height: 64,
                children: [{type: "image", src: uri, x: 0, y: 0, width: 64, height: 64}]
            });
        } catch (_) {
        }
        $("cache-status").innerHTML = `rendering avatar ${i + 1}/${N} -- cache held at <b>${imageCacheSize()}</b>`;
        updateCache();
        await sleep(30);
    }
    $("cache-status").innerHTML = `done: 24 distinct avatars rendered, cache bounded at <b>${imageCacheSize()}</b> (limit ${curLimit()}). LRU evicted the rest.`;
    btn.disabled = false;
}

/* ── wiring ──────────────────────────────────────────────────────────────── */
let raf = 0;

function scheduleRender() {
    clearTimeout(raf);
    raf = setTimeout(render, 70);
}

function syncVisibility() {
    const bt = segVal("bgtype");
    $("bgb-row").classList.toggle("hidden", bt === "solid" || bt === "image");
    $("angle-row").classList.toggle("hidden", bt !== "linear");
    $("bgfit-row").classList.toggle("hidden", bt !== "image");
    $("quality-row").style.opacity = segVal("fmt") === "png" ? ".4" : "1";
}

function syncMaxWidth() {
    const [W] = dims();
    const s = $("title-maxw");
    s.max = W - PAD;
    if (+s.value > +s.max) s.value = s.max;
    $("title-maxw-v").textContent = s.value;
}

function initInputs() {
    // sliders with formatted readouts
    const fmtters = {
        "quality": (v) => (v / 100).toFixed(2),
        "bg-angle": (v) => v + "\u00B0",
        "accent-op": (v) => (v / 100).toFixed(2),
    };
    document.querySelectorAll('input[type=range]').forEach((s) => {
        const out = $(s.id + "-v");
        s.addEventListener("input", () => {
            if (out) out.textContent = fmtters[s.id] ? fmtters[s.id](+s.value) : s.value;
            if (s.id === "cache-limit") {
                setImageCacheLimit(+s.value);
                updateCache();
                return;
            }
            scheduleRender();
        });
    });
    // colors
    document.querySelectorAll('input[type=color]').forEach((c) => {
        const h = $(c.id + "-h");
        c.addEventListener("input", () => {
            if (h) h.textContent = c.value;
            scheduleRender();
        });
    });
    // text
    ["title-text", "sub-text"].forEach((id) => $(id).addEventListener("input", scheduleRender));
    // buttons
    $("cache-stress").addEventListener("click", stress);
    $("cache-clear").addEventListener("click", () => {
        clearImageCache();
        $("cache-status").textContent = "cache cleared.";
        updateCache();
    });
    $("copy-scene").addEventListener("click", async () => {
        const full = JSON.stringify(buildScene(), (k, v) => k === "_titleBox" ? undefined : v, 2);
        try {
            await navigator.clipboard.writeText(full);
            $("copy-scene").textContent = "copied";
            setTimeout(() => $("copy-scene").textContent = "copy", 1200);
        } catch (_) {
        }
    });
}

initSegs((group) => {
    if (group === "size") syncMaxWidth();
    syncVisibility();
    scheduleRender();
});
initToggles(() => scheduleRender());
initInputs();
syncVisibility();
syncMaxWidth();
setImageCacheLimit(curLimit());

// fonts must be ready before the canvas can use them
document.fonts.ready.then(render);
Promise.all([
    document.fonts.load('700 68px "Bricolage Grotesque"'),
    document.fonts.load('600 26px "JetBrains Mono"'),
]).then(render).catch(render);
render();
