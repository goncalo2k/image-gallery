import { faker } from '@faker-js/faker';
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import type { Mock } from 'vitest';
import type { AppContext } from '../app';
import type { ImageService } from '../services/image.service';
import type { ImageMapper } from '../utils/image-mapper';
import { ImageController } from './image.controller';

type WorkerExecutionContext = NonNullable<AppContext['executionCtx']>;

const loggerErrorSpy = vi.fn();
vi.mock('../utils/logger', () => ({
  requestLogger: vi.fn(() => ({ error: loggerErrorSpy })),
}));

const cachePutSpy = vi.fn();
const cacheMatchSpy = vi.fn();
const cacheDeleteSpy = vi.fn();
beforeAll(() => {
  (globalThis as unknown as { caches: CacheStorage }).caches = {
    default: {
      put: cachePutSpy,
      match: cacheMatchSpy,
      delete: cacheDeleteSpy,
    } as unknown as Cache,
  } as unknown as CacheStorage;
});

const createServiceMock = () => {
  const mocks = {
    getImagesAuditLogs: vi.fn(),
    getImagesMetadata: vi.fn(),
    getImageById: vi.fn(),
    getImageState: vi.fn().mockResolvedValue({ hidden: false, rotation: 0 }),
    updateImage: vi.fn(),
    orderStack: vi.fn().mockResolvedValue(2),
    uploadImage: vi.fn(),
    uploadExternalImage: vi.fn(),
    deleteImage: vi.fn(),
  } satisfies Record<string, Mock>;

  return { service: mocks as unknown as ImageService, mocks };
};

const createMapperMock = () => {
  const mocks = {
    mapFormDataToImageUploadFileRequest: vi.fn(),
    mapFormDataToImageUploadUrlRequest: vi.fn(),
    mapImageUploadUrlRequestToImageUploadFileRequest: vi.fn(),
  } satisfies Record<string, Mock>;

  return { mapper: mocks as unknown as ImageMapper, mocks };
};

const createContext = (overrides?: Partial<AppContext>) => {
  const jsonSpy = vi.fn((body: unknown, init?: number | ResponseInit) => {
    const status = typeof init === 'number' ? init : init?.status ?? 200;
    return { body, status } as Response;
  });
  const baseUrl = faker.internet.url();
  const baseMethod = faker.internet.httpMethod();
  const baseReq = {
    path: baseUrl,
    method: baseMethod,
    param: vi.fn(),
    formData: vi.fn(),
    header: vi.fn(),
    raw: new Request(baseUrl, { method: baseMethod }),
  };
  const baseRes = {
    status: 200,
    headers: new Map<string, string>(),
  };
  const baseEnv = {
    ANALOGS_BUCKET: {} as R2Bucket,
    ANALOGS_METADATA_DB: {} as D1Database,
    ALT_HEADER_NAME: faker.string.alphanumeric(8),
    AI: {} as Ai,
    CLIENT_ID_HEADER: 'x-client-id',
    CLIENT_SECRET_HEADER: 'x-client-secret',
    CLIENT_ID: 'client',
    CLIENT_SECRET: 'secret',
    ALLOWED_ORIGINS: '*',
    ENABLE_AUTH: false,
    AUTH_ROUTES: '',
    LOG_LEVEL: 'info',
  } as AppContext['env'];

  const req = { ...baseReq } as unknown as AppContext['req'];
  if (overrides?.req) {
    Object.assign(req, overrides.req);
  }

  const res = { ...baseRes } as unknown as AppContext['res'];
  if (overrides?.res) {
    Object.assign(res, overrides.res);
  }

  const env = { ...baseEnv, ...(overrides?.env ?? {}) } as AppContext['env'];

  const ctx: AppContext = {
    req,
    res,
    env,
    executionCtx:
      overrides?.executionCtx ??
      ({
        waitUntil: vi.fn((promise: Promise<unknown>) => {
          promise.catch(() => undefined);
          return undefined;
        }),
        passThroughOnException: vi.fn(),
        props: {},
      } as WorkerExecutionContext),
    json: overrides?.json ?? (jsonSpy as unknown as AppContext['json']),
    set: overrides?.set ?? vi.fn(),
    get: overrides?.get ?? vi.fn(),
  } as AppContext;

  return { ctx, jsonSpy };
};

describe('ImageController', () => {
  beforeEach(() => {
    loggerErrorSpy.mockReset();
    cachePutSpy.mockReset();
    cacheMatchSpy.mockReset();
    cacheDeleteSpy.mockReset();
    cachePutSpy.mockResolvedValue(undefined);
    cacheMatchSpy.mockResolvedValue(undefined);
    cacheDeleteSpy.mockResolvedValue(true);
  });

  it('returns audit logs from service', async () => {
    const { service, mocks: serviceMocks } = createServiceMock();
    const { mapper, mocks: _mapperMocks } = createMapperMock();
    const controller = new ImageController(service, mapper);
    const { ctx, jsonSpy } = createContext();
    const auditData = { recentUploads: [], statistics: { totalImages: 0, lastUpdated: new Date().toISOString() } };
    (serviceMocks.getImagesAuditLogs as Mock).mockResolvedValue(auditData);

    const response = await controller.getImagesAudit(ctx);

    expect(serviceMocks.getImagesAuditLogs).toHaveBeenCalledWith(ctx);
    expect(jsonSpy).toHaveBeenCalledWith({ data: auditData });
    expect(response).toEqual({ body: { data: auditData }, status: 200 });
  });

  it('logs error when metadata retrieval fails', async () => {
    const { service, mocks: serviceMocks } = createServiceMock();
    const { mapper } = createMapperMock();
    const controller = new ImageController(service, mapper);
    const { ctx } = createContext();
    (serviceMocks.getImagesMetadata as Mock).mockRejectedValue(new Error('db down'));

    const result = await controller.getImagesMetadata(ctx);

    expect(loggerErrorSpy).toHaveBeenCalled();
    expect(result).toEqual({ body: { errorMessage: 'Failed to get images.' }, status: 500 });
  });

  it('returns image response with headers when found', async () => {
    const { service, mocks: serviceMocks } = createServiceMock();
    const { mapper } = createMapperMock();
    const controller = new ImageController(service, mapper);
    const name = faker.string.uuid();
    const { ctx } = createContext({
      req: {
        param: vi.fn().mockImplementation(() => name),
        raw: new Request(`https://example.com/images/${name}`),
      } as unknown as AppContext['req'],
      env: {
        ANALOGS_BUCKET: {} as R2Bucket,
        ANALOGS_METADATA_DB: {} as D1Database,
        ALT_HEADER_NAME: 'X-Image-Alt',
      } as AppContext['env'],
      executionCtx: {
        waitUntil: vi.fn((promise: Promise<unknown>) => {
          promise.catch(() => undefined);
          return undefined;
        }),
        passThroughOnException: vi.fn(),
        props: {},
      } as WorkerExecutionContext,
    });

    const description = faker.lorem.sentence();
    const contentType = 'image/png';
    const file = new File([faker.string.binary({ length: 10 })], `${name}.png`, { type: contentType });
    (serviceMocks.getImageById as Mock).mockResolvedValue({
      name,
      description,
      contentType,
      createdAt: new Date().toISOString(),
      file,
    });

    const response = await controller.getImage(ctx);

    expect(serviceMocks.getImageById).toHaveBeenCalled();
    expect(response.headers.get('Content-Type')).toBe(contentType);
    expect(response.headers.get('X-Image-Alt')).toBe(description);
  });

  const imageContext = (authorization?: string) => createContext({
    req: {
      param: vi.fn().mockReturnValue('abc'),
      header: vi.fn().mockReturnValue(authorization),
      raw: new Request('https://example.com/images/abc'),
    } as unknown as AppContext['req'],
    env: { ALT_HEADER_NAME: 'X-Image-Alt', WRITE_API_KEY: 'write-key' } as AppContext['env'],
  }).ctx;

  it('refuses a hidden image even when a copy is cached', async () => {
    const { service, mocks } = createServiceMock();
    mocks.getImageState.mockResolvedValue({ hidden: true, rotation: 0 });
    cacheMatchSpy.mockResolvedValue(new Response('cached'));

    const response = await new ImageController(service, createMapperMock().mapper).getImage(imageContext());

    expect(response.status).toBe(404);
    expect(mocks.getImageById).not.toHaveBeenCalled();
  });

  it('serves a hidden image to the write key without caching it', async () => {
    const { service, mocks } = createServiceMock();
    mocks.getImageState.mockResolvedValue({ hidden: true, rotation: 0 });
    mocks.getImageById.mockResolvedValue({ description: '', contentType: 'image/png', createdAt: 'x', file: 'body' });

    const response = await new ImageController(service, createMapperMock().mapper).getImage(imageContext('Bearer write-key'));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(cachePutSpy).not.toHaveBeenCalled();
  });

  it('caches by the stored rotation and ignores the one in the address', async () => {
    const { service, mocks } = createServiceMock();
    mocks.getImageState.mockResolvedValue({ hidden: false, rotation: 90 });
    mocks.getImageById.mockResolvedValue({ description: '', contentType: 'image/png', createdAt: 'x', file: 'body' });
    const ctx = imageContext();
    Object.assign(ctx.req, { raw: new Request('https://example.com/images/abc?rotation=180') });

    await new ImageController(service, createMapperMock().mapper).getImage(ctx);

    expect(cacheMatchSpy).toHaveBeenCalledWith('https://example.com/images/abc?rotation=90');
    expect(cachePutSpy).toHaveBeenCalledWith('https://example.com/images/abc?rotation=90', expect.anything());
    expect(mocks.getImageById).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'abc', 90);
  });

  it('does not let browsers keep a cached copy for long', async () => {
    const { service } = createServiceMock();
    cacheMatchSpy.mockResolvedValue(new Response('cached', { headers: { 'Cache-Control': 'public, max-age=31536000, immutable' } }));

    const response = await new ImageController(service, createMapperMock().mapper).getImage(imageContext());

    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');
  });

  it.each([
    [{ hidden: true }, 200],
    [{ description: ' Lisbon ' }, 200],
    [{}, 400],
    [{ hidden: 'yes' }, 400],
    [{ stack: ' Trips ' }, 200],
    [{ stack: null }, 200],
    [{ stack: ' ' }, 400],
    [{ stack: 3 }, 400],
    [{ rotation: 0 }, 200],
    [{ rotation: 270 }, 200],
    [{ rotation: 45 }, 400],
    [{ takenOn: '2019-06', location: ' Lisbon ' }, 200],
    [{ takenOn: null, location: null }, 200],
    [{ takenOn: 'June 2019' }, 400],
    [{ location: ' ' }, 400],
    [{ location: 3 }, 400],
    [{ rotation: '90' }, 400],
    [{ description: ' ', hidden: true }, 400],
  ])('updates with %j: %i', async (body, status) => {
    const { service, mocks } = createServiceMock();
    mocks.updateImage.mockResolvedValue({ id: 'abc' });
    const { ctx } = createContext({
      req: { param: vi.fn().mockReturnValue('abc'), json: vi.fn().mockResolvedValue(body) } as unknown as AppContext['req'],
    });

    const response = await new ImageController(service, createMapperMock().mapper).updateImage(ctx);
    expect(response.status).toBe(status);
  });

  it.each([
    [{ stack: 'Trips', ids: ['a', 'b'] }, 200],
    [{ stack: 'Trips', ids: ['a', 'a'] }, 400],
    [{ stack: 'Trips', ids: [] }, 400],
    [{ stack: 'Trips', ids: ['a', 1] }, 400],
    [{ ids: ['a'] }, 400],
  ])('orders a stack with %j: %i', async (body, status) => {
    const { service } = createServiceMock();
    const { ctx } = createContext({ req: { json: vi.fn().mockResolvedValue(body) } as unknown as AppContext['req'] });

    const response = await new ImageController(service, createMapperMock().mapper).orderStack(ctx);
    expect(response.status).toBe(status);
  });

  it('returns 404 response when image is missing', async () => {
    const { service, mocks: serviceMocks } = createServiceMock();
    const { mapper } = createMapperMock();
    const controller = new ImageController(service, mapper);
    const name = faker.string.uuid();
    const { ctx, jsonSpy } = createContext({
      req: {
        param: vi.fn().mockReturnValue(name),
        raw: new Request(`https://example.com/images/${name}`),
      } as unknown as AppContext['req'],
    });

    (serviceMocks.getImageById as Mock).mockResolvedValue(undefined);

    const response = await controller.getImage(ctx);

    expect(jsonSpy).toHaveBeenCalledWith({ errorMessage: `Image with id ${name} not found` }, 404);
    expect(response).toEqual({ body: { errorMessage: `Image with id ${name} not found` }, status: 404 });
  });

  it('uploads image via mapper and service', async () => {
    const { service, mocks: serviceMocks } = createServiceMock();
    const { mapper, mocks: mapperMocks } = createMapperMock();
    const controller = new ImageController(service, mapper);
    const formData = new FormData();
    const file = new File(['body'], `${faker.string.alphanumeric(6)}.png`, { type: 'image/png' });
    formData.append('file', file);
    const mappedRequest = { file };
    (mapperMocks.mapFormDataToImageUploadFileRequest as Mock).mockReturnValue(mappedRequest);
    (serviceMocks.uploadImage as Mock).mockResolvedValue({ data: {}, status: 202 });

    const { ctx } = createContext({
      req: {
        formData: vi.fn().mockResolvedValue(formData),
      } as unknown as AppContext['req'],
    });

    const response = await controller.uploadImage(ctx);

    expect(mapperMocks.mapFormDataToImageUploadFileRequest).toHaveBeenCalledWith(formData);
    expect(serviceMocks.uploadImage).toHaveBeenCalledWith(ctx, mappedRequest);
    expect(response).toEqual({ body: { data: {}, status: 202 }, status: 202 });
  });

  it('uploads external image by mapping url request', async () => {
    const { service, mocks: serviceMocks } = createServiceMock();
    const { mapper, mocks: mapperMocks } = createMapperMock();
    const controller = new ImageController(service, mapper);
    const formData = new FormData();
    const mappedUrlRequest = { fileUrl: faker.internet.url() };
    (mapperMocks.mapFormDataToImageUploadUrlRequest as Mock).mockReturnValue(mappedUrlRequest);
    (serviceMocks.uploadExternalImage as Mock).mockResolvedValue({ data: {}, status: 201 });

    const { ctx } = createContext({
      req: {
        formData: vi.fn().mockResolvedValue(formData),
      } as unknown as AppContext['req'],
    });

    const response = await controller.uploadExternalSourceImage(ctx);

    expect(mapperMocks.mapFormDataToImageUploadUrlRequest).toHaveBeenCalledWith(formData);
    expect(serviceMocks.uploadExternalImage).toHaveBeenCalledWith(ctx, mappedUrlRequest);
    expect(response.status).toBe(201);
  });

  it('returns delete response status from service', async () => {
    const { service, mocks: serviceMocks } = createServiceMock();
    const { mapper } = createMapperMock();
    const controller = new ImageController(service, mapper);
    (serviceMocks.deleteImage as Mock).mockResolvedValue({ status: 204 });
    const name = faker.string.uuid();
    const { ctx } = createContext({
      req: {
        param: vi.fn().mockReturnValue(name),
      } as unknown as AppContext['req'],
    });

    const response = await controller.deleteImage(ctx);

    expect(serviceMocks.deleteImage).toHaveBeenCalledWith(ctx, name);
    expect(response).toEqual({ body: undefined, status: 204 });
  });

  it('propagates bad requests from service during upload', async () => {
    const { service, mocks: serviceMocks } = createServiceMock();
    const { mapper, mocks: mapperMocks } = createMapperMock();
    const controller = new ImageController(service, mapper);
    const formData = new FormData();
    const mappedRequest = { file: new File(['body'], 'test.png', { type: 'image/png' }) };
    (mapperMocks.mapFormDataToImageUploadFileRequest as Mock).mockReturnValue(mappedRequest);
    (serviceMocks.uploadImage as Mock).mockResolvedValue({ errorMessage: 'Invalid file name format: File names should only include characters from a to z, numbers, the space character, underscores and hyphens, followed by a dot and a file extension', status: 400 });

    const { ctx, jsonSpy } = createContext({
      req: {
        formData: vi.fn().mockResolvedValue(formData),
      } as unknown as AppContext['req'],
    });

    const response = await controller.uploadImage(ctx);

    expect(jsonSpy).toHaveBeenCalledWith({ errorMessage: 'Invalid file name format: File names should only include characters from a to z, numbers, the space character, underscores and hyphens, followed by a dot and a file extension', status: 400 }, 400);
    expect(response).toEqual({ body: { errorMessage: 'Invalid file name format: File names should only include characters from a to z, numbers, the space character, underscores and hyphens, followed by a dot and a file extension', status: 400 }, status: 400 });
  });
});
