// Browser stub for node:url (only fileURLToPath is imported by Og.js).
export function fileURLToPath(u) {
    const s = typeof u === "string" ? u : (u && u.href) || String(u);
    return s.replace(/^file:\/\//, "");
}
export default { fileURLToPath };
