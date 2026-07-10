// Browser stub for node:fs/promises. loadFont() in the demo uses byte sources,
// so this is never hit; it exists so Og.js's static import resolves.
export async function readFile() {
    throw new Error("readFile is unavailable in the browser demo; pass font/image bytes (Uint8Array) or a data:/http URL instead.");
}
export default { readFile };
