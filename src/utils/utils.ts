import type { AppContext } from "../app";

const IMAGE_NAME_REGEX = /^[a-z0-9 _-]+(\.[a-z]+)?$/i;

export const PUBLIC_PATHS = ['/', '/health', '/docs', '/openapi.json'];
export const JWT_HEADER = 'cf-access-jwt-assertion';
export enum Environmnents { Prod = 'PROD', Staging = 'STAGING', Local = 'LOCAL' };

export const MAX_DESCRIPTION_LENGTH = 1000;
export const MAX_STACK_NAME_LENGTH = 60;
export const MAX_LOCATION_LENGTH = 80;
export const MAX_STACK_SIZE = 2000;
export const BYTES_PER_MB = 1024 * 1024;
export const ALLOWED_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml', 'image/avif'] as const;
export const ALLOWED_IMAGE_MIME_SET = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);
const ALLOWED_HTTP_PROTOCOLS = new Set(['https:']);

export function parseCsv(value: string): string[] {
    return value
        .split(',')
        .map(v => v.trim())
        .filter(Boolean);
}

export function isValidImageName(name: string | undefined | null): boolean {
    if (!name) {
        return false;
    }
    return IMAGE_NAME_REGEX.test(name);
}

export function parseErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

// A stack is a named group of photos. It exists for as long as a photo carries its name.
export function normalizeStackName(value: unknown): string | undefined {
    if (typeof value !== 'string') { return undefined; }
    return value.replace(/\s+/g, ' ').trim().slice(0, MAX_STACK_NAME_LENGTH) || undefined;
}

/** A date that may stop at the year or the month: 2019, 2019-06 or 2019-06-14. */
export function isPartialDate(value: unknown): value is string {
    if (typeof value !== 'string' || !/^[12]\d{3}(-\d{2}(-\d{2})?)?$/.test(value)) { return false; }
    // Filled up to a full date. One that does not exist, such as 30 February, moves to another day.
    const full = value + '-01-01'.slice(value.length - 4);
    const date = new Date(`${full}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(full);
}

// Descriptions are free text, but a header with a line break or a character such as an emoji is refused.
export function toHeaderValue(value: string): string {
    return value.replace(/\s+/g, ' ').replace(/[^\x20-\x7e\xa0-\xff]/gu, '?').trim();
}

export function bufferToStream(buffer: ArrayBuffer): ReadableStream<Uint8Array> {
    const stream = new Response(buffer).body;
    if (!stream) {
        throw Error('Unable to convert buffer to stream');
    }
    return stream as ReadableStream<Uint8Array>;
}

export function getPaginationParams(c: AppContext, defaultLimit = 20, maxLimit = 100): { offset: number, limit: number } {
    const offsetParam = Number.parseInt(c.req.query('offset') ?? '0', 10);
    const limitParam = Number.parseInt(c.req.query('limit') ?? String(defaultLimit), 10);

    const offset = Number.isNaN(offsetParam) || offsetParam < 0 ? 0 : offsetParam;
    const sanitizedLimit = Number.isNaN(limitParam) || limitParam <= 0 ? defaultLimit : limitParam;
    const limit = Math.min(sanitizedLimit, maxLimit);

    return { offset, limit };
}

export function normalizeContentType(contentType: string | null | undefined): string | undefined {
    if (!contentType) {
        return undefined;
    }

    const [type] = contentType.split(';');
    return type.trim().toLowerCase();
}

export function isAllowedImageContentType(contentType: string | null | undefined): contentType is string {
    if (!contentType) {
        return false;
    }

    return ALLOWED_IMAGE_MIME_SET.has(contentType.toLowerCase());
}

export function allowedImageMimeTypesList(): string {
    return ALLOWED_IMAGE_MIME_TYPES.join(', ');
}

export function parseHttpUrl(rawUrl: string): URL {
    if (!rawUrl) {
        throw Error('URL is required');
    }

    let parsedUrl: URL;
    try {
        parsedUrl = new URL(rawUrl);
    } catch (error) {
        if (error instanceof Error) {
            throw Error(`Invalid URL: ${error.message}`);
        }
        throw Error("Couldn't parse URL");
    }

    if (!ALLOWED_HTTP_PROTOCOLS.has(parsedUrl.protocol)) {
        throw Error('URL protocol must be http or https');
    }

    if (!parsedUrl.hostname) {
        throw Error('URL must include a hostname');
    }

    return parsedUrl;
}
