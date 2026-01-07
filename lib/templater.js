import Handlebars from 'handlebars';

/**
 * Extract value from object using dot-path notation
 * e.g., "data.emails" from { data: { emails: [...] } }
 */
export function extractByPath(obj, path) {
    if (!path || path === '' || path === '.') {
        return obj;
    }

    const parts = path.split('.');
    let current = obj;

    for (const part of parts) {
        if (current === null || current === undefined) {
            return null;
        }
        current = current[part];
    }

    return current;
}

/**
 * Extract recipients from payload using recipientPath
 * Returns array of email strings, or empty array if invalid
 */
export function extractRecipients(payload, recipientPath) {
    const value = extractByPath(payload, recipientPath);

    if (!value) {
        return [];
    }

    // If it's already an array, return it
    if (Array.isArray(value)) {
        return value.filter(v => typeof v === 'string' && v.trim() !== '');
    }

    // If it's a single string, wrap in array
    if (typeof value === 'string' && value.trim() !== '') {
        return [value];
    }

    return [];
}

/**
 * Validate email address format
 */
export function isValidEmail(email) {
    // Conservative email regex
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
}

/**
 * Register custom Handlebars helpers
 */
function registerHelpers() {
    // Helper to join array items
    Handlebars.registerHelper('join', function (array, separator) {
        if (!Array.isArray(array)) return '';
        return array.join(separator || ', ');
    });

    // Helper to convert to JSON
    Handlebars.registerHelper('toJson', function (obj) {
        return JSON.stringify(obj);
    });

    // Helper for lookupPath
    Handlebars.registerHelper('lookupPath', function (obj, path) {
        return extractByPath(obj, path);
    });
}

// Register helpers on module load
registerHelpers();

/**
 * Render a template with payload data
 */
export function renderTemplate(templateStr, payload) {
    try {
        const template = Handlebars.compile(templateStr);
        return template(payload);
    } catch (err) {
        throw new Error(`Template rendering failed: ${err.message}`);
    }
}

/**
 * Preview template rendering with sample payload
 */
export function previewTemplate(subjectTemplate, bodyTemplate, samplePayload, recipientPath) {
    const subject = renderTemplate(subjectTemplate, samplePayload);
    const body = renderTemplate(bodyTemplate, samplePayload);
    const recipients = extractRecipients(samplePayload, recipientPath);

    return {
        subject,
        body,
        recipients,
        valid: recipients.length > 0 && recipients.every(isValidEmail)
    };
}
