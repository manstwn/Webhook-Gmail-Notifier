import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');

// In-memory lock per file to prevent concurrent writes
const fileLocks = new Map();

/**
 * Get a lock for a file
 */
async function acquireLock(filename) {
    if (!fileLocks.has(filename)) {
        fileLocks.set(filename, Promise.resolve());
    }

    const currentLock = fileLocks.get(filename);
    let releaseLock;

    const newLock = new Promise((resolve) => {
        releaseLock = resolve;
    });

    fileLocks.set(filename, currentLock.then(() => newLock));

    await currentLock;
    return releaseLock;
}

/**
 * Ensure data directory and subdirectories exist
 */
export async function ensureDataDir() {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.mkdir(path.join(DATA_DIR, 'logs'), { recursive: true });
}

/**
 * Atomic read of JSON file
 */
export async function readJSON(filename, defaultValue = null) {
    const filePath = path.join(DATA_DIR, filename);

    try {
        const data = await fs.readFile(filePath, 'utf-8');
        return JSON.parse(data);
    } catch (err) {
        if (err.code === 'ENOENT') {
            return defaultValue;
        }
        throw err;
    }
}

/**
 * Atomic write of JSON file using tmp file + rename
 */
export async function writeJSON(filename, data) {
    const release = await acquireLock(filename);

    try {
        const filePath = path.join(DATA_DIR, filename);
        const tmpPath = filePath + '.tmp';

        const jsonStr = JSON.stringify(data, null, 2);
        await fs.writeFile(tmpPath, jsonStr, 'utf-8');
        await fs.rename(tmpPath, filePath);
    } finally {
        release();
    }
}

/**
 * Append entry to a JSON array file
 */
export async function appendToJSON(filename, entry) {
    const release = await acquireLock(filename);

    try {
        const data = await readJSON(filename, []);
        data.push(entry);
        await writeJSON(filename, data);
    } finally {
        release();
    }
}

/**
 * Update specific item in JSON array by ID
 */
export async function updateInJSON(filename, id, updater) {
    const release = await acquireLock(filename);

    try {
        const data = await readJSON(filename, []);
        const index = data.findIndex(item => item.id === id);

        if (index === -1) {
            throw new Error(`Item with id ${id} not found`);
        }

        data[index] = typeof updater === 'function' ? updater(data[index]) : { ...data[index], ...updater };
        await writeJSON(filename, data);

        return data[index];
    } finally {
        release();
    }
}

/**
 * Delete item from JSON array by ID
 */
export async function deleteFromJSON(filename, id) {
    const release = await acquireLock(filename);

    try {
        const data = await readJSON(filename, []);
        const filtered = data.filter(item => item.id !== id);
        await writeJSON(filename, filtered);

        return filtered.length < data.length;
    } finally {
        release();
    }
}
