import type { AppContext } from '../app';
import { hasValidWriteKey } from '../middleware/auth.middleware';
import type { ImageChanges, ImageService } from '../services/image.service';
import type { ImageMapper } from '../utils/image-mapper';
import { requestLogger } from '../utils/logger';
import { isPartialDate, MAX_DESCRIPTION_LENGTH, MAX_LOCATION_LENGTH, MAX_STACK_SIZE, normalizeStackName, parseErrorMessage, toHeaderValue } from '../utils/utils';

// The edge copy can live long, because every request checks visibility before using it. A browser's
// copy cannot be taken back, so it expires within the hour.
const EDGE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const PUBLIC_CACHE_CONTROL = 'public, max-age=3600';

function withCacheControl(response: Response, value: string): Response {
    const copy = new Response(response.body, response);
    copy.headers.set('Cache-Control', value);
    return copy;
}

export class ImageController {
    constructor(private imageService: ImageService, private mapperService: ImageMapper,) { }

    async getImagesAudit(c: AppContext): Promise<Response> {
        try {
            const auditLogs = await this.imageService.getImagesAuditLogs(c);
            return c.json({ data: auditLogs });
        } catch (error: unknown) {
            const logger = requestLogger(c);
            const errorMessage = parseErrorMessage(error);
            logger.error(`Failed to get audit logs: ${errorMessage}`);
            return c.json({ errorMessage: 'Failed to get audit logs.' }, 500)
        }
    }

    async getImagesMetadata(c: AppContext): Promise<Response> {
        try {
            const imagesReponse = await this.imageService.getImagesMetadata(c);
            return c.json(imagesReponse, 200);
        } catch (error: unknown) {
            const logger = requestLogger(c);
            const errorMessage = parseErrorMessage(error);
            logger.error(`Failed to get images: ${errorMessage}`);
            return c.json({ errorMessage: 'Failed to get images.' }, 500)
        }
    }

    async getImage(c: AppContext): Promise<Response> {
        const id = String(c.req.param('id'));
        try {
            // Checked before the cache, so hiding a photo also closes the copies cached at every location.
            const state = await this.imageService.getImageState(c.env.ANALOGS_METADATA_DB, id);
            if (!state || (state.hidden && !await hasValidWriteKey(c))) {
                return c.json({ errorMessage: `Image with id ${id} not found` }, 404);
            }
            const { hidden, rotation } = state;

            // Built from what is stored, not from the query, so a turned photo never gets an old copy.
            const cacheKey = new URL(c.req.raw.url);
            cacheKey.search = rotation ? `?rotation=${rotation}` : '';

            const match = hidden ? undefined : await caches.default.match(cacheKey.href);
            if (match) {
                console.info(`Matched GET request for ${id}`)
                return withCacheControl(match, PUBLIC_CACHE_CONTROL);
            }

            const image = await this.imageService.getImageById(c.env.ANALOGS_BUCKET, c.env.ANALOGS_METADATA_DB, id, rotation);
            if (!image) {
                return c.json({ errorMessage: `Image with id ${id} not found` }, 404);
            }
            if (!image.contentType) {
                return c.json({ errorMessage: `Image with id ${id} not found` }, 404);
            }

            const headerName = c.env.ALT_HEADER_NAME;
            const response = new Response(image.file, {
                headers: {
                    'Content-Type': image.contentType,
                    [headerName]: toHeaderValue(image.description),
                    'Cache-Control': hidden ? 'private, no-store' : EDGE_CACHE_CONTROL,
                    'ETag': `"${id}-${image.createdAt}-${rotation}"`,
                    'Accept-Ranges': 'bytes'
                },
            });
            if (hidden) { return response; }

            try {
                c.executionCtx.waitUntil(
                    caches.default.put(cacheKey.href, response.clone()).catch((cacheError: unknown) => {
                        console.warn('Failed to cache image:', cacheError);
                    })
                );
            } catch (cacheError) {
                console.warn('Failed to cache image:', cacheError);
            }

            return withCacheControl(response, PUBLIC_CACHE_CONTROL);
        } catch (error: unknown) {
            const logger = requestLogger(c);
            const errorMessage = parseErrorMessage(error);
            logger.error(`Failed to get image with id ${id}: ${errorMessage}`);
            return c.json({ errorMessage: 'Failed to get image.' }, 500)
        }
    }

    async uploadImage(c: AppContext): Promise<Response> {
        try {
            const formData = await c.req.formData();
            const request = this.mapperService.mapFormDataToImageUploadFileRequest(formData);
            const uploadResponse = await this.imageService.uploadImage(c, request);
            const status = uploadResponse.status ?? (uploadResponse.errorMessage ? 500 : 201);
            return c.json(uploadResponse, status);
        } catch (error: unknown) {
            const logger = requestLogger(c);
            const errorMessage = parseErrorMessage(error);
            logger.error(`Failed to upload image from file: ${errorMessage}`);
            return c.json({ errorMessage: `Failed to upload image from file: ${errorMessage}` }, 500)
        }
    }

    async uploadExternalSourceImage(c: AppContext): Promise<Response> {
        try {
            const formData = await c.req.formData();
            const request = this.mapperService.mapFormDataToImageUploadUrlRequest(formData);
            const uploadResponse = await this.imageService.uploadExternalImage(c, request);
            const status = uploadResponse.status ?? (uploadResponse.errorMessage ? 500 : 201);
            return c.json(uploadResponse, status);
        } catch (error: unknown) {
            const logger = requestLogger(c);
            const errorMessage = parseErrorMessage(error);
            logger.error(`Failed to upload image from external source: ${errorMessage}`);
            return c.json({ errorMessage: 'Failed to upload image from external source.' }, 500)
        }
    }

    async updateImage(c: AppContext): Promise<Response> {
        const id = String(c.req.param('id'));
        const body: unknown = await c.req.json().catch(() => undefined);
        const { description: rawDescription, hidden, stack: rawStack, rotation, takenOn, location: rawLocation } = (body ?? {}) as Record<string, unknown>;
        const description = typeof rawDescription === 'string' ? rawDescription.trim() : undefined;
        if (rawDescription !== undefined && (!description || description.length > MAX_DESCRIPTION_LENGTH)) {
            return c.json({ errorMessage: `A description must have 1 to ${MAX_DESCRIPTION_LENGTH} characters` }, 400);
        }
        if (hidden !== undefined && typeof hidden !== 'boolean') {
            return c.json({ errorMessage: 'hidden must be true or false' }, 400);
        }
        const stack = rawStack === null ? null : normalizeStackName(rawStack);
        if (rawStack !== undefined && stack === undefined) {
            return c.json({ errorMessage: 'stack must be a name, or null to take the image out of its stack' }, 400);
        }
        if (rotation !== undefined && rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) {
            return c.json({ errorMessage: 'rotation must be 0, 90, 180 or 270' }, 400);
        }
        if (takenOn !== undefined && takenOn !== null && !isPartialDate(takenOn)) {
            return c.json({ errorMessage: 'takenOn must be a year, month or day such as 2019, 2019-06 or 2019-06-14, or null for none' }, 400);
        }
        const location = typeof rawLocation === 'string' ? rawLocation.replace(/\s+/g, ' ').trim() : rawLocation;
        if (location !== undefined && location !== null && (typeof location !== 'string' || !location || location.length > MAX_LOCATION_LENGTH)) {
            return c.json({ errorMessage: `location must have 1 to ${MAX_LOCATION_LENGTH} characters, or be null for none` }, 400);
        }
        const changes: ImageChanges = { description, hidden, stack, rotation, takenOn, location };
        if (Object.values(changes).every((value) => value === undefined)) {
            return c.json({ errorMessage: `Send at least one of ${Object.keys(changes).join(', ')}` }, 400);
        }

        try {
            const image = await this.imageService.updateImage(c, id, changes);
            if (!image) {
                return c.json({ errorMessage: `Image with id ${id} not found` }, 404);
            }
            return c.json({ data: image }, 200);
        } catch (error: unknown) {
            const logger = requestLogger(c);
            logger.error(`Failed to update image with id ${id}: ${parseErrorMessage(error)}`);
            return c.json({ errorMessage: 'Failed to update image.' }, 500)
        }
    }

    async orderStack(c: AppContext): Promise<Response> {
        const body: unknown = await c.req.json().catch(() => undefined);
        const { stack: rawStack, ids } = (body ?? {}) as { stack?: unknown; ids?: unknown };
        const stack = normalizeStackName(rawStack);
        const isIdList = Array.isArray(ids) && ids.length > 0 && ids.length <= MAX_STACK_SIZE && ids.every((id) => typeof id === 'string');
        if (!stack || !isIdList || new Set(ids).size !== ids.length) {
            return c.json({ errorMessage: `Send a stack and its image ids in order, each once and at most ${MAX_STACK_SIZE}` }, 400);
        }

        try {
            const placed = await this.imageService.orderStack(c, stack, ids);
            return placed > 0 ? c.json({ count: placed }, 200) : c.json({ errorMessage: 'No such images in this stack' }, 404);
        } catch (error: unknown) {
            requestLogger(c).error(`Failed to order stack: ${parseErrorMessage(error)}`);
            return c.json({ errorMessage: 'Failed to order the stack.' }, 500)
        }
    }

    async deleteImage(c: AppContext): Promise<Response> {
        const id = String(c.req.param('id'));
        const cacheKey = new Request(c.req.raw.url);
        try {
            const deletedResponse = await this.imageService.deleteImage(c, id);
            if (deletedResponse.status === 500) { throw Error(`Couldn't delete image.`); }
            c.executionCtx.waitUntil(
                caches.default.delete(cacheKey).catch((cacheError: unknown) => {
                    console.warn('Failed to invalidate cache:', cacheError);
                })
            );
            return c.json(undefined, deletedResponse.status);
        }
        catch (error: unknown) {
            const logger = requestLogger(c);
            const errorMessage = parseErrorMessage(error);
            logger.error(`Failed to delete image with id ${id}: ${errorMessage}`);
            return c.json({ errorMessage: 'Failed to delete image.' }, 500)
        }
    }
}
