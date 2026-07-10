// Shared test helpers for @zakkster/lite-og. No test() calls here.

import { createCanvas, loadImage } from "@napi-rs/canvas";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
export const fixture = (name) => join(here, "fixtures", name);

export const RGB = (r, g, b) => ({ r, g, b });

export const isPng = (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
export const isJpeg = (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
export const isWebp = (b) =>
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50; // WEBP

/** Decode a rendered image buffer and expose pixel sampling + ink counting. */
export async function decode(buf) {
    const img = await loadImage(buf);
    const W = img.width, H = img.height;
    const c = createCanvas(W, H);
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const px = (x, y) => { const d = ctx.getImageData(x, y, 1, 1).data; return { r: d[0], g: d[1], b: d[2], a: d[3] }; };
    // count of pixels in a region that differ from `bg` by more than `thresh` (sum of channel deltas)
    const ink = (x, y, w, h, bg, thresh = 40) => {
        const data = ctx.getImageData(x, y, w, h).data;
        let n = 0;
        for (let i = 0; i < data.length; i += 4) {
            const d = Math.abs(data[i] - bg.r) + Math.abs(data[i + 1] - bg.g) + Math.abs(data[i + 2] - bg.b);
            if (d > thresh) n++;
        }
        return n;
    };
    // count of pixels in a region within `tol` (sum of channel deltas) of `color`
    const near = (x, y, w, h, color, tol = 60) => {
        const data = ctx.getImageData(x, y, w, h).data;
        let n = 0;
        for (let i = 0; i < data.length; i += 4) {
            const d = Math.abs(data[i] - color.r) + Math.abs(data[i + 1] - color.g) + Math.abs(data[i + 2] - color.b);
            if (d <= tol) n++;
        }
        return n;
    };
    return { W, H, px, ink, near };
}

/** A solid-color PNG as a data: URI (a cacheable image src). */
export function solidDataURI(color, w = 4, h = 4) {
    const c = createCanvas(w, h);
    const x = c.getContext("2d");
    x.fillStyle = color; x.fillRect(0, 0, w, h);
    return "data:image/png;base64," + c.toBuffer("image/png").toString("base64");
}

/** A solid-color PNG as raw bytes (a non-cacheable image src). */
export function solidBuffer(color, w = 4, h = 4) {
    const c = createCanvas(w, h);
    const x = c.getContext("2d");
    x.fillStyle = color; x.fillRect(0, 0, w, h);
    return c.toBuffer("image/png");
}

/** A wide PNG (one half red, one half blue) for testing fit modes. */
export function halfHalfDataURI(w = 40, h = 20) {
    const c = createCanvas(w, h);
    const x = c.getContext("2d");
    x.fillStyle = "#ff0000"; x.fillRect(0, 0, w / 2, h);
    x.fillStyle = "#0000ff"; x.fillRect(w / 2, 0, w / 2, h);
    return "data:image/png;base64," + c.toBuffer("image/png").toString("base64");
}
