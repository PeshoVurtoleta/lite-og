// Type definitions for @zakkster/lite-og
// Project: https://www.npmjs.com/package/@zakkster/lite-og
// Definitions by: Zahary Shinikchiev

/** Package version (matches package.json). */
export const VERSION: string;

export type OGErrorCode =
    | "missing_canvas"
    | "invalid_scene"
    | "font_load_failed"
    | "image_load_failed"
    | "unsupported_node";

/** Typed error. `code` identifies the failure category. */
export class OGError extends Error {
    name: "OGError";
    code: OGErrorCode;
    constructor(code: OGErrorCode, message: string);
}

/** An image source: a file path, http(s)/`file:`/`data:` URL string, a URL object, or raw bytes. */
export type ImageSrc = string | URL | Uint8Array | ArrayBuffer;

export interface GradientStop {
    /** Position from 0 to 1. */
    offset: number;
    /** Any CSS color string. */
    color: string;
}

export type Background =
    | string
    | {
          type: "linear-gradient";
          /** Degrees, clockwise: 0 = left-to-right, 90 = top-to-bottom. Default 0. */
          angle?: number;
          stops: GradientStop[];
      }
    | { type: "radial-gradient"; stops: GradientStop[] }
    | {
          type: "image";
          src: ImageSrc;
          /** How the image fills the canvas. Default "cover". */
          fit?: "cover" | "contain" | "fill";
          /** Cache the decoded image by src (default true; ignored for byte sources). */
          cache?: boolean;
      };

export interface TextShadow {
    color?: string;
    blur?: number;
    x?: number;
    y?: number;
}

export interface TextSpan {
    /** The text content for this styled run. */
    text: string;
    /** CSS color for this span. Defaults to the node's `color`. */
    color?: string;
    /** CSS font shorthand or family for this span (e.g. 'bold 24px Inter'). Defaults to the node's font. */
    font?: string;
}

export interface TextNode {
    type: "text";
    /** Plain text content (use this OR `spans` for rich text). Supports `\n` for hard breaks. */
    text?: string;
    /** Rich text as array of styled spans. When provided, `text` is ignored. Spans are laid out as a single flow with greedy word wrapping (and char fallback). */
    spans?: TextSpan[];
    /** Top-left x of the first line. */
    x: number;
    /** Top of the first line (textBaseline is "top"). */
    y: number;
    /** CSS font shorthand, e.g. '80px "Inter Bold"'. Takes precedence over the fields below. Used as default for spans that omit `font`. */
    font?: string;
    fontSize?: number;
    fontFamily?: string;
    fontWeight?: number | string;
    /** Default color for text / spans that do not specify their own. */
    color?: string;
    /** If set, text greedily wraps to this width (in logical px). Long words fall back to character-level breaking. */
    maxWidth?: number;
    /** Maximum number of lines to render. If content exceeds, the last rendered line is truncated with "..." ellipsis. */
    maxLines?: number;
    /** Line advance in px. Default round(fontSize * 1.25). */
    lineHeight?: number;
    /** Horizontal alignment of each line. With maxWidth, within the box; otherwise relative to x. */
    align?: "left" | "center" | "right";
    /** Extra letter spacing in px (applied when the backend supports it). */
    letterSpacing?: number;
    opacity?: number;
    shadow?: TextShadow;
}

export interface RectNode {
    type: "rect";
    x: number;
    y: number;
    width: number;
    height: number;
    fill?: string;
    /** Corner radius in px. */
    radius?: number;
    stroke?: string;
    strokeWidth?: number;
    opacity?: number;
}

export interface ImageNode {
    type: "image";
    src: ImageSrc;
    x: number;
    y: number;
    /** Defaults to the image's natural width. */
    width?: number;
    /** Defaults to the image's natural height. */
    height?: number;
    /** How the image fills its box. Default stretches (fill). */
    fit?: "cover" | "contain" | "fill";
    /** Rounded-corner clip radius in px. */
    radius?: number;
    opacity?: number;
    /** Cache the decoded image by src (default true; ignored for byte sources). */
    cache?: boolean;
}

export interface LineNode {
    type: "line";
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    stroke?: string;
    strokeWidth?: number;
    cap?: "butt" | "round" | "square";
    opacity?: number;
}

/** A translate-only container. Children are positioned relative to (x, y). */
export interface GroupNode {
    type: "group";
    x?: number;
    y?: number;
    opacity?: number;
    children: Node[];
}

export type Node = TextNode | RectNode | ImageNode | LineNode | GroupNode;

export interface Scene {
    /** Logical width in px. */
    width: number;
    /** Logical height in px. */
    height: number;
    /** Solid color, gradient, or fitted image. Omit for a transparent background. */
    background?: Background;
    /** Drawn in array order over the background. */
    children?: Node[];
    /** Output format. Default "png". */
    format?: "png" | "jpeg" | "webp";
    /** Encoder quality 0..1 for jpeg/webp. */
    quality?: number;
    /** Hi-DPI multiplier: output resolution is width*scale by height*scale; coordinates stay logical. Default 1. */
    scale?: number;
}

/**
 * Render a scene to an image Buffer (PNG by default; JPEG/WebP via `format`).
 * Rejects with an {@link OGError} on invalid input or a font/image failure.
 */
export function renderOG(scene: Scene): Promise<Buffer>;

/**
 * Register a font family for use in text nodes. `source` is a file path, a
 * `file:` URL/URL object, or font bytes. Process-global.
 */
export function loadFont(family: string, source: string | URL | Uint8Array | ArrayBuffer): Promise<void>;

/** All font families the backend can use (registered + system). */
export function listFonts(): Promise<string[]>;

/** Empty the decoded-image cache. */
export function clearImageCache(): void;

/** Current number of decoded images held in the cache. */
export function imageCacheSize(): number;

/** Set the maximum number of decoded images kept in the cache (default 100; 0 disables caching). */
export function setImageCacheLimit(n: number): void;
