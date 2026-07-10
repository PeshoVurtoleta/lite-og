// Browser backend adapter for @zakkster/lite-og.
// ---------------------------------------------------------------------------
// Og.js's drawing code is platform-agnostic Canvas2D. The only platform seam
// is the backend it imports as "@napi-rs/canvas": a canvas factory, an image
// loader, and a font registry. In Node that's the native @napi-rs/canvas; here
// we adapt to the browser's own Canvas2D / Image / FontFace. This is exactly
// the peer-dependency boundary the library documents -- the engine is unchanged.

let _target = null;
/** Direct the next createCanvas() to draw onto a specific (visible) canvas. */
export function useTarget(el) { _target = el; }

export function createCanvas(width, height) {
    const el = _target || document.createElement("canvas");
    _target = null; // one-shot
    el.width = width;
    el.height = height;
    if (!el.toBuffer) {
        // Og.js passes jpeg/webp quality as 0..100; the browser wants 0..1.
        el.toBuffer = (mime = "image/png", quality) => {
            const url = el.toDataURL(mime, typeof quality === "number" ? quality / 100 : undefined);
            const b64 = url.slice(url.indexOf(",") + 1);
            const bin = atob(b64);
            const out = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
            return out;
        };
    }
    return el;
}

export function loadImage(src) {
    return new Promise((resolve, reject) => {
        let url, revoke = false;
        if (src instanceof Uint8Array || src instanceof ArrayBuffer) { url = URL.createObjectURL(new Blob([src])); revoke = true; }
        else if (typeof src === "string") url = src;
        else if (src && typeof src.href === "string") url = src.href;
        else { reject(new Error("unsupported image source")); return; }
        const img = new Image();
        if (/^https?:/i.test(url)) img.crossOrigin = "anonymous";
        img.onload = () => { if (revoke) URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { if (revoke) URL.revokeObjectURL(url); reject(new Error("image failed to load or decode")); };
        img.src = url;
    });
}

export const GlobalFonts = {
    _fams: new Set(),
    register(data, family) {
        try {
            const ff = new FontFace(family, data instanceof Uint8Array || data instanceof ArrayBuffer ? data : new Uint8Array());
            ff.load().then((f) => document.fonts.add(f)).catch(() => {});
            this._fams.add(family);
            return true;
        } catch { return false; }
    },
    registerFromPath() { return false; }, // browser path: loadFont reads bytes and calls register()
    has(family) { try { return this._fams.has(family) || document.fonts.check(`16px "${family}"`); } catch { return this._fams.has(family); } },
    get families() {
        const list = [...this._fams].map((family) => ({ family }));
        for (const f of ["sans-serif", "serif", "monospace"]) list.push({ family: f });
        return list;
    },
};
