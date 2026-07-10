/**
 * @zakkster/lite-og v1.1.0
 * ------------------------
 * Server-side Open Graph image generation. A declarative scene description
 * renders to a PNG/JPEG/WebP Buffer via Canvas2D (@napi-rs/canvas) -- a
 * framework-agnostic replacement for @vercel/og for non-React stacks.
 *
 *   - Plain scene-graph API (absolute coordinates, no flexbox): text, rect,
 *     image, line, and translate-only groups.
 *   - **Text v2**: Greedy word-wrap + character-level fallback break for words
 *     wider than maxWidth. `maxLines` + "..." ellipsis truncation. Per-span
 *     rich text (`spans: [{ text, color?, font? }]`) laid out as a single flow
 *     (mixed styles, shared wrapping & line progression).
 *   - Backgrounds: solid color, linear/radial gradient, or a fitted image.
 *   - Hi-DPI via `scale` (logical coordinates stay put; output resolution grows).
 *   - Bounded LRU image cache so long-lived servers can't be OOM'd by per-request
 *     remote sources.
 *
 * @napi-rs/canvas is a PEER dependency, imported lazily: lite-og's own
 * dependency tree is empty, and a missing backend produces a clear OGError
 * rather than an import-time crash.
 *
 * Public surface: {@link renderOG}, {@link loadFont}, {@link listFonts},
 * {@link clearImageCache}, {@link setImageCacheLimit}, {@link OGError}.
 */

import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";

/** Package version. Kept in sync with package.json and the test assertion. */
export const VERSION = "1.1.0";

/* --- Errors ---------------------------------------------------------------- */

/** Typed error. `code` is one of the OGErrorCode values. */
export class OGError extends Error {
    constructor(code, message) {
        super(message);
        this.name = "OGError";
        this.code = code;
    }
}

/* --- Lazy @napi-rs/canvas loader ------------------------------------------- */

let _canvas = null;
async function backend() {
    if (_canvas) return _canvas;
    try {
        _canvas = await import("@napi-rs/canvas");
    } catch (e) {
        throw new OGError(
            "missing_canvas",
            "@zakkster/lite-og requires the peer dependency '@napi-rs/canvas'. Install it with: npm install @napi-rs/canvas",
        );
    }
    return _canvas;
}

/* --- Bytes helpers --------------------------------------------------------- */

const isBytes = (x) => x instanceof Uint8Array || x instanceof ArrayBuffer;
const toBuf = (x) => (x instanceof ArrayBuffer ? Buffer.from(new Uint8Array(x)) : x);

/* --- Fonts ----------------------------------------------------------------- */

/**
 * Register a font family for use in text nodes (via the `font` shorthand or
 * `fontFamily`). Source may be a file path, a `file://` URL/URL object, or font
 * bytes (Buffer / Uint8Array / ArrayBuffer). Process-global (the canvas backend
 * registers fonts globally).
 */
export async function loadFont(family, source) {
    if (typeof family !== "string" || family.length === 0) {
        throw new OGError("font_load_failed", "loadFont(family, source): family must be a non-empty string.");
    }
    const { GlobalFonts } = await backend();
    try {
        let buf;
        if (source instanceof URL) {
            buf = await readFile(source.protocol === "file:" ? fileURLToPath(source) : source);
        } else if (typeof source === "string") {
            buf = await readFile(source.startsWith("file://") ? fileURLToPath(source) : source);
        } else if (isBytes(source)) {
            buf = toBuf(source);
        } else {
            throw new Error("source must be a file path, file:// URL, or font bytes (Buffer/Uint8Array/ArrayBuffer)");
        }
        const ok = GlobalFonts.register(buf, family);
        if (ok === false) throw new Error("the backend rejected the font (unreadable or unsupported format)");
    } catch (e) {
        if (e instanceof OGError) throw e;
        throw new OGError("font_load_failed", `Failed to load font "${family}": ${e.message}`);
    }
}

/** All font families the backend can use (registered + system). */
export async function listFonts() {
    const { GlobalFonts } = await backend();
    const fams = GlobalFonts.families;
    if (!Array.isArray(fams)) return [];
    const out = [];
    for (const f of fams) { const name = typeof f === "string" ? f : f && f.family; if (name) out.push(name); }
    return out;
}

/* --- Bounded LRU image cache ----------------------------------------------- */
// A long-lived server rendering per-request remote images (avatars, etc.) must
// never grow an unbounded cache. This is a minimal zero-dependency LRU: at
// capacity it evicts only the least-recently-used entry (Map preserves
// insertion order; a cache hit re-inserts to mark it most-recent).

const _imgCache = new Map();
let _cacheMax = 100;

/** Set the maximum number of decoded images kept in the cache (default 100; 0 disables). */
export function setImageCacheLimit(n) {
    if (!Number.isFinite(n) || n < 0) throw new OGError("invalid_scene", "setImageCacheLimit(n): n must be a non-negative number.");
    _cacheMax = Math.floor(n);
    while (_imgCache.size > _cacheMax) _imgCache.delete(_imgCache.keys().next().value);
}

/** Empty the decoded-image cache. */
export function clearImageCache() { _imgCache.clear(); }

/** Current number of decoded images held in the cache (for monitoring/limits). */
export function imageCacheSize() { return _imgCache.size; }

function cacheGet(key) {
    const v = _imgCache.get(key);
    if (v !== undefined) { _imgCache.delete(key); _imgCache.set(key, v); } // mark most-recent
    return v;
}
function cacheSet(key, img) {
    if (_cacheMax <= 0) return;
    if (_imgCache.has(key)) _imgCache.delete(key);
    else if (_imgCache.size >= _cacheMax) _imgCache.delete(_imgCache.keys().next().value); // evict LRU
    _imgCache.set(key, img);
}

/* --- Image resolution ------------------------------------------------------ */

function describeSrc(src) {
    if (typeof src === "string") return src.length > 64 ? src.slice(0, 64) + "..." : src;
    if (src instanceof URL) return src.href;
    if (src instanceof Uint8Array) return `<${src.byteLength}-byte buffer>`;
    if (src instanceof ArrayBuffer) return `<${src.byteLength}-byte ArrayBuffer>`;
    return String(src);
}
// Returns { key, arg }: key is the cache key (null = not cacheable), arg is what
// to hand the backend's loadImage (string path/url/data, or a Buffer).
function imageKeyArg(src) {
    if (src instanceof URL) return { key: src.href, arg: src.protocol === "file:" ? fileURLToPath(src) : src.href };
    if (typeof src === "string") return { key: src, arg: src.startsWith("file://") ? fileURLToPath(src) : src };
    if (src instanceof Uint8Array) return { key: null, arg: src };
    if (src instanceof ArrayBuffer) return { key: null, arg: toBuf(src) };
    return { key: null, arg: null };
}
async function resolveImage(src, useCache) {
    const { loadImage } = await backend();
    const { key, arg } = imageKeyArg(src);
    if (arg == null) throw new OGError("image_load_failed", `Invalid image src (${describeSrc(src)}); expected a path, URL, data URI, or bytes.`);
    if (useCache && key != null) { const hit = cacheGet(key); if (hit !== undefined) return hit; }
    let img;
    try { img = await loadImage(arg); }
    catch (e) { throw new OGError("image_load_failed", `Failed to load image (${describeSrc(src)}): ${e.message}`); }
    if (useCache && key != null) cacheSet(key, img);
    return img;
}

/* --- Text layout helpers (v2: word + char fallback, rich spans, maxLines) -- */

function fontSizeOf(fontStr) {
    const m = /(\d+(?:\.\d+)?)px/.exec(fontStr);
    return m ? parseFloat(m[1]) : 32;
}

function resolveFont(node) {
    if (typeof node.font === "string" && node.font) return node.font;
    const size = Number.isFinite(node.fontSize) ? node.fontSize : 32;
    const fam = node.fontFamily ? `"${node.fontFamily}"` : "sans-serif";
    const weight = node.fontWeight != null ? node.fontWeight + " " : "";
    return `${weight}${size}px ${fam}`;
}

function resolveFontForSpan(span, node) {
    if (span && typeof span.font === "string" && span.font) return span.font;
    return resolveFont(node);
}

function getColorForSpan(span, node) {
    if (span && typeof span.color === "string") return span.color;
    return node.color || "#000000";
}

/** Plain text greedy wrap with character-level fallback break for long words. */
function wrapText(ctx, text, maxWidth) {
    const paragraphs = String(text || "").split("\n");
    const lines = [];
    for (const para of paragraphs) {
        if (!para) {
            lines.push("");
            continue;
        }
        if (!(maxWidth > 0)) {
            lines.push(para);
            continue;
        }
        const words = para.split(/\s+/).filter((w) => w.length > 0);
        if (words.length === 0) {
            lines.push("");
            continue;
        }
        let current = words[0];
        for (let i = 1; i < words.length; i++) {
            const test = current + " " + words[i];
            if (ctx.measureText(test).width <= maxWidth) {
                current = test;
            } else {
                lines.push(current);
                current = words[i];
            }
        }
        lines.push(current);
    }
    // Post-process: break any remaining lines that exceed maxWidth (long words)
    const finalLines = [];
    for (const line of lines) {
        if (maxWidth > 0 && ctx.measureText(line).width > maxWidth) {
            // char-by-char break
            let chunk = "";
            for (const ch of line) {
                const t = chunk + ch;
                if (ctx.measureText(t).width <= maxWidth) {
                    chunk = t;
                } else {
                    if (chunk) finalLines.push(chunk);
                    chunk = ch;
                }
            }
            if (chunk) finalLines.push(chunk);
        } else {
            finalLines.push(line);
        }
    }
    return finalLines;
}

/** Rich spans wrapper: returns Line[] where each Line is Segment[].
 *  Segments keep their style; wrapping is greedy across the concatenated flow.
 *  Supports \n for hard breaks and char fallback for long words inside spans.
 */
function wrapRichText(ctx, spans, maxWidth, node) {
    if (!Array.isArray(spans) || spans.length === 0) return [];
    const lines = [];
    let currentLine = [];
    let currentW = 0;

    const measure = (str, fnt) => {
        const oldFont = ctx.font;
        ctx.font = fnt;
        const w = ctx.measureText(str).width;
        ctx.font = oldFont;
        return w;
    };

    const pushLine = () => {
        if (currentLine.length > 0) {
            lines.push(currentLine);
            currentLine = [];
            currentW = 0;
        }
    };

    for (const span of spans) {
        if (!span || typeof span.text !== "string" || span.text.length === 0) continue;
        const font = resolveFontForSpan(span, node);
        const color = getColorForSpan(span, node);
        const text = span.text;
        let idx = 0;

        while (idx < text.length) {
            const ch = text[idx];
            if (ch === "\n") {
                pushLine();
                idx++;
                continue;
            }
            if (/\s/.test(ch)) {
                idx++;
                continue;
            }
            // collect next word (non-whitespace run)
            let end = idx;
            while (end < text.length && !/[\s\n]/.test(text[end])) end++;
            const word = text.slice(idx, end);
            idx = end;
            if (!word) continue;

            const wordW = measure(word, font);
            const hasPrev = currentLine.length > 0;
            const sep = hasPrev ? " " : "";
            const sepW = hasPrev ? measure(sep, font) : 0;
            const addW = sepW + wordW;

            if (maxWidth > 0 && currentW + addW > maxWidth && hasPrev) {
                // break before this word
                pushLine();
                if (wordW <= maxWidth) {
                    currentLine.push({ text: word, font, color, width: wordW });
                    currentW = wordW;
                } else {
                    // char-break long word
                    let chunk = "";
                    let cW = 0;
                    for (const c of word) {
                        const tW = measure(chunk + c, font);
                        if (tW <= maxWidth) {
                            chunk += c;
                            cW = tW;
                        } else {
                            if (chunk) {
                                currentLine.push({ text: chunk, font, color, width: cW });
                                currentW = cW;
                                pushLine();
                            }
                            chunk = c;
                            cW = measure(c, font);
                        }
                    }
                    if (chunk) {
                        currentLine = [{ text: chunk, font, color, width: cW }];
                        currentW = cW;
                    }
                }
            } else if (maxWidth > 0 && wordW > maxWidth && !hasPrev) {
                // long word starting a line -> char break
                let chunk = "";
                let cW = 0;
                for (const c of word) {
                    const tW = measure(chunk + c, font);
                    if (tW <= maxWidth) {
                        chunk += c;
                        cW = tW;
                    } else {
                        if (chunk) {
                            currentLine.push({ text: chunk, font, color, width: cW });
                            currentW = cW;
                            pushLine();
                        }
                        chunk = c;
                        cW = measure(c, font);
                    }
                }
                if (chunk) {
                    currentLine = [{ text: chunk, font, color, width: cW }];
                    currentW = cW;
                }
            } else {
                // fits on current line
                const segText = hasPrev ? sep + word : word;
                const segW = hasPrev ? addW : wordW;
                currentLine.push({ text: segText, font, color, width: segW });
                currentW += segW;
            }
        }
    }
    pushLine();
    return lines;
}

/** Truncate a plain string to fit maxWidth with trailing ellipsis. */
function truncateWithEllipsis(ctx, text, maxWidth) {
    const s = String(text || "");
    if (!s) return "";
    const ellipsis = "...";
    const ellW = ctx.measureText(ellipsis).width;
    if (maxWidth <= ellW) return ellipsis;
    let out = s;
    while (out.length > 0 && ctx.measureText(out + ellipsis).width > maxWidth) {
        out = out.slice(0, -1);
    }
    return out + ellipsis;
}

/* --- Node drawing ---------------------------------------------------------- */

function drawText(ctx, node) {
    if (node.text == null && (!node.spans || !Array.isArray(node.spans))) {
        throw new OGError("invalid_scene", "text node requires a `text` string or `spans` array.");
    }
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) {
        throw new OGError("invalid_scene", "text node requires numeric `x` and `y`.");
    }

    const defaultFont = resolveFont(node);
    const size = fontSizeOf(defaultFont);
    const lineHeight = Number.isFinite(node.lineHeight) ? node.lineHeight : Math.round(size * 1.25);
    const align = node.align === "center" || node.align === "right" ? node.align : "left";
    const hasSpacing = node.letterSpacing != null && "letterSpacing" in ctx;
    const maxW = Number.isFinite(node.maxWidth) && node.maxWidth > 0 ? node.maxWidth : 0;
    const maxL = Number.isFinite(node.maxLines) && node.maxLines > 0 ? node.maxLines : 0;

    ctx.save();
    if (node.opacity != null) ctx.globalAlpha *= clamp01(node.opacity);
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    if (hasSpacing) ctx.letterSpacing = node.letterSpacing + "px";
    if (node.shadow) {
        const s = node.shadow;
        ctx.shadowColor = s.color || "rgba(0,0,0,0.5)";
        ctx.shadowBlur = s.blur || 0;
        ctx.shadowOffsetX = s.x || 0;
        ctx.shadowOffsetY = s.y || 0;
    }

    const isRich = !!(node.spans && Array.isArray(node.spans) && node.spans.length > 0);
    ctx.font = defaultFont;

    let wrapped;
    if (isRich) {
        wrapped = wrapRichText(ctx, node.spans, maxW, node);
    } else {
        wrapped = wrapText(ctx, node.text, maxW);
    }

    // maxLines + ellipsis truncation
    if (maxL > 0 && wrapped.length > maxL) {
        const keep = wrapped.slice(0, maxL - 1);
        let last = wrapped[maxL - 1];
        if (last != null) {
            if (isRich && Array.isArray(last) && last.length > 0) {
                // Truncate the last segment of the rich line, accounting for the
                // width already taken by the preceding segments on that line so
                // the ellipsis fits the maxWidth box (not just the last segment).
                const lastSeg = last[last.length - 1];
                let precedingW = 0;
                for (let s = 0; s < last.length - 1; s++) precedingW += last[s].width || 0;
                const ell = "...";
                const oldF = ctx.font;
                ctx.font = lastSeg.font || defaultFont;
                const ellW = ctx.measureText(ell).width;
                let base = lastSeg.text || "";
                let baseW = lastSeg.width || ctx.measureText(base).width;
                while (base.length > 0 && precedingW + baseW + ellW > maxW) {
                    base = base.slice(0, -1);
                    baseW = ctx.measureText(base).width;
                }
                lastSeg.text = base + ell;
                lastSeg.width = baseW + ellW;
                ctx.font = oldF;
                keep.push(last);
            } else if (!isRich) {
                const lastStr = typeof last === "string" ? last : String(last);
                const truncated = truncateWithEllipsis(ctx, lastStr, maxW);
                keep.push(truncated);
            } else {
                keep.push(last);
            }
        }
        wrapped = keep;
    }

    // draw each (logical) line
    for (let li = 0; li < wrapped.length; li++) {
        const lineItem = wrapped[li];
        let segments = [];
        let lineW = 0;

        if (isRich && Array.isArray(lineItem)) {
            segments = lineItem;
            lineW = segments.reduce((sum, s) => sum + (s.width || 0), 0);
        } else {
            const txt = typeof lineItem === "string" ? lineItem : String(lineItem || "");
            const w = ctx.measureText(txt).width;
            const col = node.color || "#000000";
            segments = [{ text: txt, font: defaultFont, color: col, width: w }];
            lineW = w;
        }

        // alignment
        let startX = node.x;
        if (align !== "left") {
            if (maxW > 0) {
                const offset = (maxW - lineW) / (align === "center" ? 2 : 1);
                startX = node.x + (align === "center" ? offset : (maxW - lineW));
            } else {
                startX = align === "center" ? node.x - lineW / 2 : node.x - lineW;
            }
        }

        let drawX = startX;
        for (const seg of segments) {
            ctx.font = seg.font || defaultFont;
            ctx.fillStyle = seg.color || node.color || "#000000";
            ctx.fillText(seg.text || "", drawX, node.y + li * lineHeight);
            drawX += seg.width || ctx.measureText(seg.text || "").width;
        }
    }

    ctx.restore();
}

function pathRect(ctx, x, y, w, h, radius) {
    ctx.beginPath();
    if (radius > 0) {
        const r = Math.min(radius, w / 2, h / 2);
        // arcTo is supported across all @napi-rs/canvas versions (unlike roundRect)
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    } else {
        ctx.rect(x, y, w, h);
    }
}

function drawRect(ctx, node) {
    if (![node.x, node.y, node.width, node.height].every(Number.isFinite)) {
        throw new OGError("invalid_scene", "rect node requires numeric `x`, `y`, `width`, `height`.");
    }
    ctx.save();
    if (node.opacity != null) ctx.globalAlpha *= clamp01(node.opacity);
    pathRect(ctx, node.x, node.y, node.width, node.height, node.radius || 0);
    if (node.fill) { ctx.fillStyle = node.fill; ctx.fill(); }
    if (node.stroke) { ctx.strokeStyle = node.stroke; ctx.lineWidth = node.strokeWidth || 1; ctx.stroke(); }
    ctx.restore();
}

function drawLine(ctx, node) {
    if (![node.x1, node.y1, node.x2, node.y2].every(Number.isFinite)) {
        throw new OGError("invalid_scene", "line node requires numeric `x1`, `y1`, `x2`, `y2`.");
    }
    ctx.save();
    if (node.opacity != null) ctx.globalAlpha *= clamp01(node.opacity);
    ctx.strokeStyle = node.stroke || "#000000";
    ctx.lineWidth = node.strokeWidth || 1;
    ctx.lineCap = node.cap || "butt";
    ctx.beginPath();
    ctx.moveTo(node.x1, node.y1);
    ctx.lineTo(node.x2, node.y2);
    ctx.stroke();
    ctx.restore();
}

// fit an iw x ih image into the dest box (dx,dy,dw,dh)
function drawFitted(ctx, img, dx, dy, dw, dh, fit) {
    const iw = img.width, ih = img.height;
    if (fit === "contain") {
        const s = Math.min(dw / iw, dh / ih), w = iw * s, h = ih * s;
        ctx.drawImage(img, dx + (dw - w) / 2, dy + (dh - h) / 2, w, h);
    } else if (fit === "cover") {
        const s = Math.max(dw / iw, dh / ih), w = iw * s, h = ih * s;
        ctx.drawImage(img, dx + (dw - w) / 2, dy + (dh - h) / 2, w, h);
    } else { // fill (stretch) or unset
        ctx.drawImage(img, dx, dy, dw, dh);
    }
}

async function drawImage(ctx, node) {
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) throw new OGError("invalid_scene", "image node requires numeric `x` and `y`.");
    if (node.src == null) throw new OGError("invalid_scene", "image node requires a `src`.");
    const img = await resolveImage(node.src, node.cache !== false);
    const dw = Number.isFinite(node.width) ? node.width : img.width;
    const dh = Number.isFinite(node.height) ? node.height : img.height;
    ctx.save();
    if (node.opacity != null) ctx.globalAlpha *= clamp01(node.opacity);
    if (node.radius > 0) { pathRect(ctx, node.x, node.y, dw, dh, node.radius); ctx.clip(); }
    else if (node.fit === "cover") { pathRect(ctx, node.x, node.y, dw, dh, 0); ctx.clip(); }
    drawFitted(ctx, img, node.x, node.y, dw, dh, node.fit);
    ctx.restore();
}

async function drawGroup(ctx, node) {
    const children = node.children || [];
    if (!Array.isArray(children)) throw new OGError("invalid_scene", "group node `children` must be an array.");
    ctx.save();
    if (node.x || node.y) ctx.translate(node.x || 0, node.y || 0);
    if (node.opacity != null) ctx.globalAlpha *= clamp01(node.opacity);
    for (let i = 0; i < children.length; i++) await drawNode(ctx, children[i]);
    ctx.restore();
}

async function drawNode(ctx, node) {
    if (!node || typeof node !== "object") throw new OGError("unsupported_node", `Each child must be a node object; got ${typeof node}.`);
    switch (node.type) {
        case "text": drawText(ctx, node); return;
        case "rect": drawRect(ctx, node); return;
        case "line": drawLine(ctx, node); return;
        case "image": await drawImage(ctx, node); return;
        case "group": await drawGroup(ctx, node); return;
        default: throw new OGError("unsupported_node", `Unknown node type: ${JSON.stringify(node.type)}. Use text, rect, image, line, or group.`);
    }
}

const clamp01 = (n) => (n < 0 ? 0 : n > 1 ? 1 : n);

/* --- Backgrounds ----------------------------------------------------------- */

async function paintBackground(ctx, bg, W, H) {
    if (bg == null) return; // transparent
    if (typeof bg === "string") { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); return; }
    if (!bg || typeof bg !== "object") throw new OGError("invalid_scene", "scene.background must be a color string or a background object.");

    if (bg.type === "linear-gradient" || bg.type === "radial-gradient") {
        if (!Array.isArray(bg.stops) || bg.stops.length === 0) throw new OGError("invalid_scene", `${bg.type} requires a non-empty stops array.`);
        let grad;
        if (bg.type === "linear-gradient") {
            // angle in degrees: 0 = left->right, 90 = top->bottom, clockwise.
            const a = (Number.isFinite(bg.angle) ? bg.angle : 0) * Math.PI / 180;
            const cx = W / 2, cy = H / 2, dx = Math.cos(a) * W / 2, dy = Math.sin(a) * H / 2;
            grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
        } else {
            grad = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) / 2);
        }
        for (const s of bg.stops) grad.addColorStop(clamp01(s.offset), s.color);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        return;
    }
    if (bg.type === "image") {
        if (bg.src == null) throw new OGError("invalid_scene", "image background requires a `src`.");
        const img = await resolveImage(bg.src, bg.cache !== false);
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
        drawFitted(ctx, img, 0, 0, W, H, bg.fit || "cover");
        ctx.restore();
        return;
    }
    throw new OGError("invalid_scene", `Unsupported background type: ${JSON.stringify(bg.type)}.`);
}

/* --- Render ---------------------------------------------------------------- */

function validateScene(scene) {
    if (!scene || typeof scene !== "object") throw new OGError("invalid_scene", "renderOG(scene): scene must be an object.");
    if (!Number.isFinite(scene.width) || scene.width <= 0 || !Number.isFinite(scene.height) || scene.height <= 0) {
        throw new OGError("invalid_scene", "scene.width and scene.height must be positive numbers.");
    }
    if (scene.children != null && !Array.isArray(scene.children)) throw new OGError("invalid_scene", "scene.children must be an array.");
    if (scene.format != null && !["png", "jpeg", "webp"].includes(scene.format)) {
        throw new OGError("invalid_scene", `Unsupported format: ${JSON.stringify(scene.format)}. Use 'png', 'jpeg', or 'webp'.`);
    }
    if (scene.scale != null && (!Number.isFinite(scene.scale) || scene.scale <= 0)) throw new OGError("invalid_scene", "scene.scale must be a positive number.");
}

/**
 * Render a scene to an image Buffer (PNG by default; JPEG/WebP via `format`).
 * Rejects with an {@link OGError} on invalid input or a font/image failure.
 */
export async function renderOG(scene) {
    validateScene(scene);
    const { createCanvas } = await backend();
    const W = scene.width, H = scene.height;
    const scale = Number.isFinite(scene.scale) && scene.scale > 0 ? scene.scale : 1;
    const canvas = createCanvas(Math.round(W * scale), Math.round(H * scale));
    const ctx = canvas.getContext("2d");
    if (scale !== 1) ctx.scale(scale, scale);

    await paintBackground(ctx, scene.background, W, H);
    const children = scene.children || [];
    for (let i = 0; i < children.length; i++) await drawNode(ctx, children[i]);

    const fmt = scene.format || "png";
    if (fmt === "png") return canvas.toBuffer("image/png");
    // JPEG/WebP quality: public API is 0..1 (browser convention); backend wants 0..100.
    const q = Number.isFinite(scene.quality) ? Math.round(clamp01(scene.quality) * 100) : undefined;
    return canvas.toBuffer(fmt === "jpeg" ? "image/jpeg" : "image/webp", q);
}
