/* eslint-disable @typescript-eslint/no-invalid-void-type */

import type { Next } from "hono"
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { AppContext } from "../app";
import { requestLogger } from "../utils/logger";
import { Environmnents, JWT_HEADER, parseCsv, PUBLIC_PATHS } from "../utils/utils"

export function pathMatches(requestPath: string, protectedPath: string): boolean {
    if (protectedPath === '*') { return true }
    return requestPath === protectedPath || requestPath.startsWith(`${protectedPath}/`)
}



const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Viewing photos is public. Anything that changes the gallery is not, whatever AUTH_ROUTES says.
export function isWriteRequest(c: AppContext): boolean {
    return !READ_METHODS.has(c.req.method);
}

// Compares digests, so neither the key's length nor its content leaks through timing.
export async function hasValidWriteKey(c: AppContext): Promise<boolean> {
    const expected = c.env.WRITE_API_KEY;
    const header = c.req.header('authorization');
    if (!expected || !header?.startsWith('Bearer ')) { return false; }

    const encoder = new TextEncoder();
    const [a, b] = await Promise.all(
        [header.slice('Bearer '.length), expected].map(async (value) =>
            new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))),
    );
    return a.reduce((diff, byte, i) => diff | (byte ^ b[i]), 0) === 0;
}

export function shouldRequireAuth(c: AppContext): boolean {
    const authEnabled = c.env.ENABLE_AUTH;
    if (!authEnabled) { return false; }
    if (isWriteRequest(c)) { return true; }

    if (PUBLIC_PATHS.some((publicPath) => pathMatches(c.req.path, publicPath))) {
        return false;
    }

    const protectedEndpoints = parseCsv(c.env.AUTH_ROUTES);

    if (protectedEndpoints.length === 0) {
        return true;
    }

    return protectedEndpoints.some(endpoint => pathMatches(c.req.path, endpoint));
}

export async function authMiddleware(c: AppContext, next: Next): Promise<Response | void> {
    if (!shouldRequireAuth(c) || c.env.ENVIRONMENT === Environmnents.Local) {
        return next();
    }

    if (isWriteRequest(c) && await hasValidWriteKey(c)) {
        return next();
    }

    const logger = requestLogger(c);

    if ((!c.env.POLICY_AUD || !c.env.TEAM_DOMAIN)) {
        logger.debug('Failed with unavailable Policy AUD or Team Domain on PROD.');
        return c.json({ errorMessage: 'Unauthorized' }, 401);
    }


    const jwtToken = c.req.header(JWT_HEADER);

    if (!jwtToken) {
        logger.debug('Failed with unavailable auth token.');
        return c.json({ errorMessage: 'Unauthorized' }, 401);
    }
    try {
        // Create JWKS from team domain
        const JWKS = createRemoteJWKSet(
            new URL(`${c.env.TEAM_DOMAIN}/cdn-cgi/access/certs`),
        );

        await jwtVerify(jwtToken, JWKS, {
            issuer: c.env.TEAM_DOMAIN,
            audience: c.env.POLICY_AUD,
        });

    } catch (error) {
        // Token verification failed
        const message = error instanceof Error ? error.message : "Unknown error";
        logger.debug(`Failed with invalid token: ${message}`);
        return c.json({ errorMessage: 'Unauthorized' }, 401);
    }

    await next();
}
