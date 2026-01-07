import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import { readJSON, appendToJSON } from '../lib/storage.js';
import { extractRecipients, isValidEmail, renderTemplate } from '../lib/templater.js';
import { sendEmails } from '../lib/mailer.js';
import { verifyHMAC } from '../lib/hmac.js';

const router = express.Router();

/**
 * Public webhook receiver endpoint
 * POST /webhook/:endpoint
 */
router.post('/:endpoint', async (req, res) => {
    const { endpoint } = req.params;
    const payload = req.body;

    try {
        // 1. Find webhook by endpoint
        const webhooks = await readJSON('webhooks.json', []);
        const webhook = webhooks.find(w => w.endpoint === endpoint && w.active);

        if (!webhook) {
            return res.status(404).json({ error: 'Webhook endpoint not found' });
        }

        // 2. Verify HMAC signature if secret is set
        if (webhook.secret) {
            const signature = req.headers['x-hook-signature'];
            const rawBody = JSON.stringify(payload);

            if (!verifyHMAC(webhook.secret, rawBody, signature)) {
                return res.status(401).json({ error: 'Invalid signature' });
            }
        }

        // 3. Extract recipients
        const recipients = extractRecipients(payload, webhook.recipientPath);

        // Validate recipients
        const validRecipients = recipients.filter(isValidEmail);

        if (validRecipients.length === 0) {
            const deliveryEntry = {
                id: uuidv4(),
                webhookId: webhook.id,
                endpoint: webhook.endpoint,
                recipients: [],
                payloadSample: payload,
                subject: '',
                bodyType: webhook.bodyType,
                status: 'failed',
                results: [],
                attempts: 0,
                sentAt: new Date().toISOString()
            };

            await appendToJSON('deliveries.json', deliveryEntry);

            return res.status(400).json({
                error: 'No valid recipients found',
                extractedRecipients: recipients,
                recipientPath: webhook.recipientPath
            });
        }

        // Check max recipients limit
        const maxRecipients = webhook.options?.maxRecipients || 500;
        if (validRecipients.length > maxRecipients) {
            return res.status(400).json({
                error: `Too many recipients (max: ${maxRecipients})`,
                count: validRecipients.length
            });
        }

        // 4. Render templates
        let subject, body;
        try {
            subject = renderTemplate(webhook.subjectTemplate, payload);
            body = renderTemplate(webhook.bodyTemplate, payload);
        } catch (err) {
            return res.status(400).json({
                error: 'Template rendering failed',
                details: err.message
            });
        }

        // 5. Get email park configuration
        const emailParks = await readJSON('email_parks.json', []);
        const emailPark = emailParks.find(ep => ep.id === webhook.fromId);

        if (!emailPark) {
            return res.status(500).json({ error: 'Email configuration not found' });
        }

        // 6. Send emails
        const sendMode = webhook.options?.sendMode || 'individual';
        const results = await sendEmails(
            emailPark.smtp,
            emailPark.from,
            validRecipients,
            subject,
            body,
            webhook.bodyType,
            sendMode
        );

        // 7. Determine overall status
        const successCount = results.filter(r => r.status === 'success').length;
        const failedCount = results.filter(r => r.status === 'failed').length;

        let status;
        if (failedCount === 0) {
            status = 'success';
        } else if (successCount === 0) {
            status = 'failed';
        } else {
            status = 'partial_failed';
        }

        // 8. Log delivery
        const deliveryEntry = {
            id: uuidv4(),
            webhookId: webhook.id,
            endpoint: webhook.endpoint,
            recipients: validRecipients,
            payloadSample: payload,
            subject,
            bodyType: webhook.bodyType,
            status,
            results,
            attempts: Math.max(...results.map(r => r.attempts || 1)),
            sentAt: new Date().toISOString()
        };

        await appendToJSON('deliveries.json', deliveryEntry);

        // 9. Return response
        res.json({
            ok: status !== 'failed',
            status,
            results: results.map(r => ({
                to: r.to,
                status: r.status,
                error: r.error
            }))
        });

    } catch (err) {
        console.error('Webhook processing error:', err);

        // Log error
        try {
            await appendToJSON('errors.json', {
                timestamp: new Date().toISOString(),
                endpoint,
                error: err.message,
                stack: err.stack
            });
        } catch (logErr) {
            console.error('Failed to log error:', logErr);
        }

        res.status(500).json({ error: 'Internal server error' });
    }
});

export default router;
