import bcrypt from 'bcrypt';
import { readJSON } from './storage.js';

/**
 * Verify PIN against stored hash
 */
export async function verifyPIN(pin) {
    const pinData = await readJSON('pin.json');

    if (!pinData || !pinData.pinHash) {
        return false;
    }

    return await bcrypt.compare(pin, pinData.pinHash);
}

/**
 * Hash a PIN for storage
 */
export async function hashPIN(pin) {
    return await bcrypt.hash(pin, 10);
}

/**
 * Middleware to check if user is authenticated
 */
export function requireAuth(req, res, next) {
    if (!req.session || !req.session.authenticated) {
        return res.status(401).json({ error: 'Authentication required' });
    }
    next();
}
