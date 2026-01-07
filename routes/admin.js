import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import { readJSON, writeJSON, updateInJSON, deleteFromJSON, appendToJSON } from '../lib/storage.js';
import { requireAuth, verifyPIN } from '../lib/auth.js';
import { testSMTPConnection } from '../lib/mailer.js';
import { previewTemplate } from '../lib/templater.js';
import crypto from 'crypto';

const router = express.Router();

// ===== AUTH ROUTES =====

router.post('/login', async (req, res) => {
    const { pin } = req.body;

    if (!pin) {
        return res.status(400).json({ error: 'PIN required' });
    }

    const isValid = await verifyPIN(pin);

    if (!isValid) {
        return res.status(401).json({ error: 'Invalid PIN' });
    }

    req.session.authenticated = true;
    res.json({ ok: true });
});

router.post('/logout', (req, res) => {
    req.session.destroy();
    res.json({ ok: true });
});

// ===== WEBHOOKS ROUTES =====

router.get('/webhooks', requireAuth, async (req, res) => {
    try {
        const webhooks = await readJSON('webhooks.json', []);

        // Mask secrets
        const masked = webhooks.map(w => ({
            ...w,
            secret: w.secret ? '***hidden***' : null
        }));

        res.json(masked);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/webhooks/:id', requireAuth, async (req, res) => {
    try {
        const webhooks = await readJSON('webhooks.json', []);
        const webhook = webhooks.find(w => w.id === req.params.id);

        if (!webhook) {
            return res.status(404).json({ error: 'Webhook not found' });
        }

        res.json({
            ...webhook,
            secret: webhook.secret ? '***hidden***' : null
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/webhooks', requireAuth, async (req, res) => {
    try {
        const {
            name,
            endpoint,
            recipientPath,
            subjectTemplate,
            bodyType = 'html',
            bodyTemplate,
            fromId,
            secret,
            testPayload,
            options = {}
        } = req.body;

        // Validation
        if (!name || !recipientPath || !subjectTemplate || !bodyTemplate || !fromId) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        // Generate endpoint if not provided
        const finalEndpoint = endpoint || crypto.randomBytes(8).toString('hex');

        // Check if endpoint is unique
        const webhooks = await readJSON('webhooks.json', []);
        const exists = webhooks.some(w => w.endpoint === finalEndpoint && w.active);

        if (exists) {
            return res.status(400).json({ error: 'Endpoint already exists' });
        }

        // Verify email park exists
        const emailParks = await readJSON('email_parks.json', []);
        const parkExists = emailParks.some(ep => ep.id === fromId);

        if (!parkExists) {
            return res.status(400).json({ error: 'Email park not found' });
        }

        const newWebhook = {
            id: uuidv4(),
            name,
            endpoint: finalEndpoint,
            recipientPath,
            subjectTemplate,
            bodyType,
            bodyTemplate,
            fromId,
            secret: secret || null,
            active: true,
            testPayload: testPayload || {},
            options: {
                sendMode: options.sendMode || 'individual',
                maxRecipients: options.maxRecipients || 500,
                validateEmails: options.validateEmails !== false
            },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        webhooks.push(newWebhook);
        await writeJSON('webhooks.json', webhooks);

        res.json({
            ...newWebhook,
            secret: newWebhook.secret ? '***hidden***' : null
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/webhooks/:id', requireAuth, async (req, res) => {
    try {
        const updates = { ...req.body };
        delete updates.id; // Don't allow ID changes
        delete updates.createdAt; // Don't allow createdAt changes

        updates.updatedAt = new Date().toISOString();

        const updated = await updateInJSON('webhooks.json', req.params.id, (current) => ({
            ...current,
            ...updates
        }));

        res.json({
            ...updated,
            secret: updated.secret ? '***hidden***' : null
        });
    } catch (err) {
        res.status(err.message.includes('not found') ? 404 : 500).json({ error: err.message });
    }
});

router.delete('/webhooks/:id', requireAuth, async (req, res) => {
    try {
        const deleted = await deleteFromJSON('webhooks.json', req.params.id);

        if (!deleted) {
            return res.status(404).json({ error: 'Webhook not found' });
        }

        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/webhooks/:id/test', requireAuth, async (req, res) => {
    try {
        const webhooks = await readJSON('webhooks.json', []);
        const webhook = webhooks.find(w => w.id === req.params.id);

        if (!webhook) {
            return res.status(404).json({ error: 'Webhook not found' });
        }

        const testPayload = req.body.payload || webhook.testPayload;

        if (!testPayload || Object.keys(testPayload).length === 0) {
            return res.status(400).json({ error: 'Test payload required' });
        }

        const preview = previewTemplate(
            webhook.subjectTemplate,
            webhook.bodyTemplate,
            testPayload,
            webhook.recipientPath
        );

        res.json({
            preview,
            payload: testPayload
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/webhooks/:id/logs', requireAuth, async (req, res) => {
    try {
        const deliveries = await readJSON('deliveries.json', []);
        const filtered = deliveries.filter(d => d.webhookId === req.params.id);

        // Sort by date, newest first
        filtered.sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt));

        // Optional pagination
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 50;
        const start = (page - 1) * limit;
        const end = start + limit;

        res.json({
            total: filtered.length,
            page,
            limit,
            data: filtered.slice(start, end)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ===== EMAIL PARKS ROUTES =====

router.get('/email-parks', requireAuth, async (req, res) => {
    try {
        const emailParks = await readJSON('email_parks.json', []);

        // Mask SMTP passwords
        const masked = emailParks.map(ep => ({
            ...ep,
            smtp: {
                ...ep.smtp,
                pass: '***hidden***'
            }
        }));

        res.json(masked);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/email-parks', requireAuth, async (req, res) => {
    try {
        const { name, from, smtp, meta = {} } = req.body;

        if (!name || !from || !smtp || !smtp.host || !smtp.user || !smtp.pass) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        // Test SMTP connection
        const testResult = await testSMTPConnection(smtp);

        if (!testResult.success) {
            return res.status(400).json({
                error: 'SMTP connection failed',
                details: testResult.error
            });
        }

        const emailParks = await readJSON('email_parks.json', []);

        const newPark = {
            id: uuidv4(),
            name,
            from,
            smtp: {
                host: smtp.host,
                port: smtp.port || 587,
                secure: smtp.secure || false,
                user: smtp.user,
                pass: smtp.pass // In production, consider encrypting this
            },
            meta: {
                verified: true,
                notes: meta.notes || ''
            },
            createdAt: new Date().toISOString()
        };

        emailParks.push(newPark);
        await writeJSON('email_parks.json', emailParks);

        res.json({
            ...newPark,
            smtp: {
                ...newPark.smtp,
                pass: '***hidden***'
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/email-parks/:id', requireAuth, async (req, res) => {
    try {
        const updates = { ...req.body };
        delete updates.id;
        delete updates.createdAt;

        // If SMTP config changed, test it
        if (updates.smtp) {
            const testResult = await testSMTPConnection(updates.smtp);

            if (!testResult.success) {
                return res.status(400).json({
                    error: 'SMTP connection failed',
                    details: testResult.error
                });
            }

            updates.meta = { ...updates.meta, verified: true };
        }

        const updated = await updateInJSON('email_parks.json', req.params.id, (current) => ({
            ...current,
            ...updates
        }));

        res.json({
            ...updated,
            smtp: {
                ...updated.smtp,
                pass: '***hidden***'
            }
        });
    } catch (err) {
        res.status(err.message.includes('not found') ? 404 : 500).json({ error: err.message });
    }
});

router.delete('/email-parks/:id', requireAuth, async (req, res) => {
    try {
        // Check if any webhook uses this park
        const webhooks = await readJSON('webhooks.json', []);
        const inUse = webhooks.some(w => w.fromId === req.params.id);

        if (inUse) {
            return res.status(400).json({
                error: 'Cannot delete email park in use by webhooks'
            });
        }

        const deleted = await deleteFromJSON('email_parks.json', req.params.id);

        if (!deleted) {
            return res.status(404).json({ error: 'Email park not found' });
        }

        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/email-parks/:id/test', requireAuth, async (req, res) => {
    try {
        const emailParks = await readJSON('email_parks.json', []);
        const park = emailParks.find(ep => ep.id === req.params.id);

        if (!park) {
            return res.status(404).json({ error: 'Email park not found' });
        }

        const testResult = await testSMTPConnection(park.smtp);

        res.json(testResult);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ===== LOGS ROUTES =====

router.get('/logs', requireAuth, async (req, res) => {
    try {
        const deliveries = await readJSON('deliveries.json', []);

        let filtered = [...deliveries];

        // Filter by webhook ID
        if (req.query.webhookId) {
            filtered = filtered.filter(d => d.webhookId === req.query.webhookId);
        }

        // Filter by status
        if (req.query.status) {
            filtered = filtered.filter(d => d.status === req.query.status);
        }

        // Filter by date range
        if (req.query.startDate) {
            const startDate = new Date(req.query.startDate);
            filtered = filtered.filter(d => new Date(d.sentAt) >= startDate);
        }

        if (req.query.endDate) {
            const endDate = new Date(req.query.endDate);
            filtered = filtered.filter(d => new Date(d.sentAt) <= endDate);
        }

        // Sort by date, newest first
        filtered.sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt));

        // Pagination
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 50;
        const start = (page - 1) * limit;
        const end = start + limit;

        res.json({
            total: filtered.length,
            page,
            limit,
            data: filtered.slice(start, end)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/logs/:id', requireAuth, async (req, res) => {
    try {
        const deliveries = await readJSON('deliveries.json', []);
        const delivery = deliveries.find(d => d.id === req.params.id);

        if (!delivery) {
            return res.status(404).json({ error: 'Delivery log not found' });
        }

        res.json(delivery);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ===== STATS ROUTES =====

router.get('/stats', requireAuth, async (req, res) => {
    try {
        const deliveries = await readJSON('deliveries.json', []);
        const webhooks = await readJSON('webhooks.json', []);
        const emailParks = await readJSON('email_parks.json', []);

        // Calculate stats for last 24 hours
        const now = new Date();
        const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

        const recentDeliveries = deliveries.filter(d => new Date(d.sentAt) >= yesterday);

        const stats = {
            totalWebhooks: webhooks.length,
            activeWebhooks: webhooks.filter(w => w.active).length,
            totalEmailParks: emailParks.length,
            last24h: {
                totalSends: recentDeliveries.length,
                successful: recentDeliveries.filter(d => d.status === 'success').length,
                failed: recentDeliveries.filter(d => d.status === 'failed').length,
                partialFailed: recentDeliveries.filter(d => d.status === 'partial_failed').length
            },
            allTime: {
                totalSends: deliveries.length,
                successful: deliveries.filter(d => d.status === 'success').length,
                failed: deliveries.filter(d => d.status === 'failed').length
            }
        };

        res.json(stats);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

export default router;
