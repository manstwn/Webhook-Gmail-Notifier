import crypto from 'crypto';

/**
 * Generate HMAC-SHA256 signature
 */
export function generateHMAC(secret, payload) {
    const hmac = crypto.createHmac('sha256', secret);
    hmac.update(typeof payload === 'string' ? payload : JSON.stringify(payload));
    return 'sha256=' + hmac.digest('hex');
}

/**
 * Verify HMAC signature from request header
 */
export function verifyHMAC(secret, payload, signature) {
    if (!signature || !signature.startsWith('sha256=')) {
        return false;
    }

    const expectedSignature = generateHMAC(secret, payload);

    // Use timing-safe comparison to prevent timing attacks
    return crypto.timingSafeEqual(
        Buffer.from(signature),
        Buffer.from(expectedSignature)
    );
}
