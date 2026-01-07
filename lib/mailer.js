import nodemailer from 'nodemailer';

/**
 * Sleep utility for retry backoff
 */
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Create nodemailer transporter from SMTP config
 */
function createTransporter(smtpConfig) {
    return nodemailer.createTransport({
        host: smtpConfig.host,
        port: smtpConfig.port,
        secure: smtpConfig.secure,
        auth: {
            user: smtpConfig.user,
            pass: smtpConfig.pass
        }
    });
}

/**
 * Test SMTP connection
 */
export async function testSMTPConnection(smtpConfig) {
    const transporter = createTransporter(smtpConfig);

    try {
        await transporter.verify();
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

/**
 * Send a single email with retry logic
 */
async function sendSingleEmail(transporter, mailOptions, maxRetries = 3) {
    const backoffDelays = [1000, 5000, 15000]; // 1s, 5s, 15s

    for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
            const info = await transporter.sendMail(mailOptions);
            return {
                success: true,
                messageId: info.messageId,
                attempts: attempt + 1
            };
        } catch (err) {
            // Check if it's a permanent error (like invalid recipient)
            const isPermanent = err.responseCode >= 500 && err.responseCode < 600;

            if (isPermanent || attempt === maxRetries - 1) {
                return {
                    success: false,
                    error: err.message,
                    attempts: attempt + 1
                };
            }

            // Wait before retry
            await sleep(backoffDelays[attempt]);
        }
    }

    return {
        success: false,
        error: 'Max retries exceeded',
        attempts: maxRetries
    };
}

/**
 * Send emails to multiple recipients
 * @param {Object} smtpConfig - SMTP configuration
 * @param {string} from - Sender email address
 * @param {Array} recipients - Array of recipient email addresses
 * @param {string} subject - Email subject
 * @param {string} body - Email body
 * @param {string} bodyType - 'html' or 'plain'
 * @param {string} sendMode - 'individual' or 'bcc'
 * @returns {Object} Results with per-recipient status
 */
export async function sendEmails(smtpConfig, from, recipients, subject, body, bodyType = 'html', sendMode = 'individual') {
    const transporter = createTransporter(smtpConfig);
    const results = [];

    if (sendMode === 'bcc') {
        // Send single email with all recipients in BCC
        const mailOptions = {
            from,
            bcc: recipients.join(', '),
            subject,
            [bodyType === 'html' ? 'html' : 'text']: body
        };

        const result = await sendSingleEmail(transporter, mailOptions);

        // Mark all recipients with same status
        recipients.forEach(to => {
            results.push({
                to,
                status: result.success ? 'success' : 'failed',
                error: result.error || null,
                attempts: result.attempts
            });
        });
    } else {
        // Send individual emails (recommended)
        for (const to of recipients) {
            const mailOptions = {
                from,
                to,
                subject,
                [bodyType === 'html' ? 'html' : 'text']: body
            };

            const result = await sendSingleEmail(transporter, mailOptions);

            results.push({
                to,
                status: result.success ? 'success' : 'failed',
                error: result.error || null,
                attempts: result.attempts
            });
        }
    }

    return results;
}
