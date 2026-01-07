import { readJSON, writeJSON, ensureDataDir } from '../lib/storage.js';
import { hashPIN } from '../lib/auth.js';
import readline from 'readline';

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

function question(prompt) {
    return new Promise((resolve) => {
        rl.question(prompt, resolve);
    });
}

async function main() {
    console.log('=== PIN Initialization ===\n');

    // Ensure data directory exists
    await ensureDataDir();

    // Check if PIN already exists
    const existing = await readJSON('pin.json');

    if (existing && existing.pinHash) {
        const answer = await question('PIN already exists. Do you want to reset it? (y/N): ');
        if (answer.toLowerCase() !== 'y') {
            console.log('Aborted.');
            rl.close();
            return;
        }
    }

    const pin = await question('Enter new PIN (4-8 digits): ');

    if (!/^\d{4,8}$/.test(pin)) {
        console.error('Error: PIN must be 4-8 digits.');
        rl.close();
        return;
    }

    const confirm = await question('Confirm PIN: ');

    if (pin !== confirm) {
        console.error('Error: PINs do not match.');
        rl.close();
        return;
    }

    console.log('\nHashing PIN...');
    const pinHash = await hashPIN(pin);

    await writeJSON('pin.json', { pinHash });

    console.log('✓ PIN saved successfully!');
    console.log('\nYou can now login to the dashboard using this PIN.\n');

    rl.close();
}

main().catch(err => {
    console.error('Error:', err);
    process.exit(1);
});
