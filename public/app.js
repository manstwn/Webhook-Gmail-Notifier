// State management
const state = {
    authenticated: false,
    webhooks: [],
    emailParks: [],
    logs: [],
    stats: null
};

// Utility functions
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => document.querySelectorAll(selector);

async function api(endpoint, options = {}) {
    const response = await fetch(`/api${endpoint}`, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...options.headers
        }
    });

    if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Request failed' }));
        throw new Error(error.error || 'Request failed');
    }

    return response.json();
}

function showError(message) {
    alert('Error: ' + message);
}

function showSuccess(message) {
    alert(message);
}

// Page navigation
function showPage(pageName) {
    $$('.view').forEach(view => view.classList.remove('active'));
    $$('.nav-item').forEach(nav => nav.classList.remove('active'));

    const view = $(`#${pageName}-view`);
    const navItem = $(`.nav-item[data-page="${pageName}"]`);

    if (view) view.classList.add('active');
    if (navItem) navItem.classList.add('active');

    // Load data for the page
    switch (pageName) {
        case 'dashboard':
            loadDashboard();
            break;
        case 'webhooks':
            loadWebhooks();
            break;
        case 'email-parks':
            loadEmailParks();
            break;
        case 'logs':
            loadLogs();
            break;
    }
}

// Modal functions
function showModal(modalId, content) {
    const modal = $(`#${modalId}`);
    const overlay = $('#modal-overlay');

    modal.innerHTML = content;
    modal.classList.add('active');
    overlay.classList.add('active');

    overlay.onclick = () => closeModal(modalId);
}

function closeModal(modalId) {
    const modal = $(`#${modalId}`);
    const overlay = $('#modal-overlay');

    modal.classList.remove('active');
    overlay.classList.remove('active');
}

// Login handling
$('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = $('#pin-input').value;
    const errorEl = $('#login-error');

    try {
        await api('/login', {
            method: 'POST',
            body: JSON.stringify({ pin })
        });

        state.authenticated = true;
        $('#login-page').style.display = 'none';
        $('#dashboard-page').style.display = 'grid';
        showPage('dashboard');
    } catch (err) {
        errorEl.textContent = err.message;
    }
});

// Logout
$('#logout-btn').addEventListener('click', async (e) => {
    e.preventDefault();

    try {
        await api('/logout', { method: 'POST' });
        location.reload();
    } catch (err) {
        showError(err.message);
    }
});

// Navigation
$$('.nav-item[data-page]').forEach(item => {
    item.addEventListener('click', (e) => {
        e.preventDefault();
        const page = item.dataset.page;
        showPage(page);
    });
});

// Dashboard
async function loadDashboard() {
    try {
        const stats = await api('/stats');
        state.stats = stats;

        $('#stat-total-webhooks').textContent = stats.totalWebhooks;
        $('#stat-active-webhooks').textContent = stats.activeWebhooks;
        $('#stat-email-parks').textContent = stats.totalEmailParks;
        $('#stat-24h-sends').textContent = stats.last24h.totalSends;
        $('#stat-24h-success').textContent = stats.last24h.successful;
        $('#stat-24h-failed').textContent = stats.last24h.failed;
    } catch (err) {
        showError('Failed to load stats: ' + err.message);
    }
}

// Webhooks
async function loadWebhooks() {
    try {
        const webhooks = await api('/webhooks');
        state.webhooks = webhooks;
        renderWebhooks();
    } catch (err) {
        showError('Failed to load webhooks: ' + err.message);
    }
}

function renderWebhooks() {
    const container = $('#webhooks-list');

    if (state.webhooks.length === 0) {
        container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">📭</div><p>No webhooks yet. Create your first one!</p></div>';
        return;
    }

    container.innerHTML = state.webhooks.map(webhook => `
    <div class="data-card">
      <div class="data-card-header">
        <div>
          <div class="data-card-title">${webhook.name}</div>
          <span class="badge ${webhook.active ? 'badge-success' : 'badge-error'}">
            ${webhook.active ? 'Active' : 'Inactive'}
          </span>
        </div>
        <div class="data-card-actions">
          <button class="btn btn-small btn-secondary" onclick="viewWebhook('${webhook.id}')">Edit</button>
          <button class="btn btn-small btn-secondary" onclick="testWebhook('${webhook.id}')">Test</button>
          <button class="btn btn-small btn-danger" onclick="deleteWebhook('${webhook.id}')">Delete</button>
        </div>
      </div>
      <div class="data-card-body">
        <div class="code-block">POST /webhook/${webhook.endpoint}</div>
      </div>
      <div class="data-card-meta">
        <div class="meta-item">
          <div class="meta-label">Recipient Path</div>
          <div class="meta-value">${webhook.recipientPath || '(root)'}</div>
        </div>
        <div class="meta-item">
          <div class="meta-label">Body Type</div>
          <div class="meta-value">${webhook.bodyType}</div>
        </div>
        <div class="meta-item">
          <div class="meta-label">Created</div>
          <div class="meta-value">${new Date(webhook.createdAt).toLocaleDateString()}</div>
        </div>
      </div>
    </div>
  `).join('');
}

$('#create-webhook-btn').addEventListener('click', () => {
    showWebhookModal();
});

async function showWebhookModal(webhookId = null) {
    const webhook = webhookId ? state.webhooks.find(w => w.id === webhookId) : null;
    const emailParks = state.emailParks.length ? state.emailParks : await api('/email-parks');

    const content = `
    <div class="modal-header">
      <h2 class="modal-title">${webhook ? 'Edit' : 'Create'} Webhook</h2>
      <button class="modal-close" onclick="closeModal('webhook-modal')">×</button>
    </div>
    <div class="modal-body">
      <form id="webhook-form">
        <div class="form-group">
          <label class="form-label">Name</label>
          <input type="text" name="name" value="${webhook?.name || ''}" required>
        </div>
        <div class="form-group">
          <label class="form-label">Endpoint</label>
          <input type="text" name="endpoint" value="${webhook?.endpoint || ''}" placeholder="Leave empty to auto-generate">
          <div class="form-help">Public URL will be: /webhook/{endpoint}</div>
        </div>
        <div class="form-group">
          <label class="form-label">Recipient Path</label>
          <input type="text" name="recipientPath" value="${webhook?.recipientPath || ''}" placeholder="e.g., data.emails" required>
          <div class="form-help">Dot-path to extract recipient email(s) from payload</div>
        </div>
        <div class="form-group">
          <label class="form-label">From (Email Park)</label>
          <select name="fromId" required>
            ${emailParks.map(ep => `
              <option value="${ep.id}" ${webhook?.fromId === ep.id ? 'selected' : ''}>${ep.name}</option>
            `).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Subject Template</label>
          <input type="text" name="subjectTemplate" value="${webhook?.subjectTemplate || ''}" placeholder="Hello {{name}}" required>
        </div>
        <div class="form-group">
          <label class="form-label">Body Type</label>
          <select name="bodyType">
            <option value="html" ${webhook?.bodyType === 'html' ? 'selected' : ''}>HTML</option>
            <option value="plain" ${webhook?.bodyType === 'plain' ? 'selected' : ''}>Plain Text</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Body Template</label>
          <textarea name="bodyTemplate" rows="6" required>${webhook?.bodyTemplate || ''}</textarea>
          <div class="form-help">Use Handlebars syntax: {{variable}}, {{#each items}}...{{/each}}</div>
        </div>
        <div class="form-group">
          <label class="form-label">Secret (optional)</label>
          <input type="text" name="secret" value="${webhook?.secret && webhook.secret !== '***hidden***' ? webhook.secret : ''}" placeholder="For HMAC signature verification">
        </div>
      </form>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary" onclick="closeModal('webhook-modal')">Cancel</button>
      <button class="btn btn-primary" onclick="saveWebhook('${webhookId || ''}')">Save</button>
    </div>
  `;

    showModal('webhook-modal', content);
}

async function saveWebhook(webhookId) {
    const form = $('#webhook-form');
    const formData = new FormData(form);
    const data = Object.fromEntries(formData);

    try {
        if (webhookId) {
            await api(`/webhooks/${webhookId}`, {
                method: 'PUT',
                body: JSON.stringify(data)
            });
        } else {
            await api('/webhooks', {
                method: 'POST',
                body: JSON.stringify(data)
            });
        }

        closeModal('webhook-modal');
        loadWebhooks();
        showSuccess('Webhook saved successfully!');
    } catch (err) {
        showError(err.message);
    }
}

function viewWebhook(id) {
    showWebhookModal(id);
}

async function testWebhook(id) {
    const payload = prompt('Enter test payload (JSON):');
    if (!payload) return;

    try {
        const parsedPayload = JSON.parse(payload);
        const result = await api(`/webhooks/${id}/test`, {
            method: 'POST',
            body: JSON.stringify({ payload: parsedPayload })
        });

        alert(`Preview:\n\nRecipients: ${result.preview.recipients.join(', ')}\n\nSubject: ${result.preview.subject}\n\nBody:\n${result.preview.body.substring(0, 200)}...`);
    } catch (err) {
        showError(err.message);
    }
}

async function deleteWebhook(id) {
    if (!confirm('Are you sure you want to delete this webhook?')) return;

    try {
        await api(`/webhooks/${id}`, { method: 'DELETE' });
        loadWebhooks();
        showSuccess('Webhook deleted successfully!');
    } catch (err) {
        showError(err.message);
    }
}

// Email Parks
async function loadEmailParks() {
    try {
        const emailParks = await api('/email-parks');
        state.emailParks = emailParks;
        renderEmailParks();
    } catch (err) {
        showError('Failed to load email parks: ' + err.message);
    }
}

function renderEmailParks() {
    const container = $('#email-parks-list');

    if (state.emailParks.length === 0) {
        container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">✉️</div><p>No email parks yet. Add one to get started!</p></div>';
        return;
    }

    container.innerHTML = state.emailParks.map(park => `
    <div class="data-card">
      <div class="data-card-header">
        <div>
          <div class="data-card-title">${park.name}</div>
          <span class="badge ${park.meta.verified ? 'badge-success' : 'badge-warning'}">
            ${park.meta.verified ? 'Verified' : 'Not Verified'}
          </span>
        </div>
        <div class="data-card-actions">
          <button class="btn btn-small btn-secondary" onclick="testEmailPark('${park.id}')">Test SMTP</button>
          <button class="btn btn-small btn-danger" onclick="deleteEmailPark('${park.id}')">Delete</button>
        </div>
      </div>
      <div class="data-card-meta">
        <div class="meta-item">
          <div class="meta-label">From</div>
          <div class="meta-value">${park.from}</div>
        </div>
        <div class="meta-item">
          <div class="meta-label">SMTP Host</div>
          <div class="meta-value">${park.smtp.host}:${park.smtp.port}</div>
        </div>
        <div class="meta-item">
          <div class="meta-label">Created</div>
          <div class="meta-value">${new Date(park.createdAt).toLocaleDateString()}</div>
        </div>
      </div>
    </div>
  `).join('');
}

$('#create-park-btn').addEventListener('click', () => {
    showEmailParkModal();
});

function showEmailParkModal() {
    const content = `
    <div class="modal-header">
      <h2 class="modal-title">Add Email Park</h2>
      <button class="modal-close" onclick="closeModal('park-modal')">×</button>
    </div>
    <div class="modal-body">
      <form id="park-form">
        <div class="form-group">
          <label class="form-label">Name</label>
          <input type="text" name="name" required>
        </div>
        <div class="form-group">
          <label class="form-label">From Email</label>
          <input type="text" name="from" placeholder="Display Name <email@example.com>" required>
        </div>
        <div class="form-group">
          <label class="form-label">SMTP Host</label>
          <input type="text" name="smtp.host" required>
        </div>
        <div class="form-group">
          <label class="form-label">SMTP Port</label>
          <input type="number" name="smtp.port" value="587" required>
        </div>
        <div class="form-group">
          <label class="form-label">SMTP User</label>
          <input type="text" name="smtp.user" required>
        </div>
        <div class="form-group">
          <label class="form-label">SMTP Password</label>
          <input type="password" name="smtp.pass" required>
        </div>
        <div class="form-group">
          <label class="form-label">Notes (optional)</label>
          <textarea name="meta.notes" rows="2"></textarea>
        </div>
      </form>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary" onclick="closeModal('park-modal')">Cancel</button>
      <button class="btn btn-primary" onclick="saveEmailPark()">Save & Test</button>
    </div>
  `;

    showModal('park-modal', content);
}

async function saveEmailPark() {
    const form = $('#park-form');
    const formData = new FormData(form);

    const data = {
        name: formData.get('name'),
        from: formData.get('from'),
        smtp: {
            host: formData.get('smtp.host'),
            port: parseInt(formData.get('smtp.port')),
            user: formData.get('smtp.user'),
            pass: formData.get('smtp.pass')
        },
        meta: {
            notes: formData.get('meta.notes')
        }
    };

    try {
        await api('/email-parks', {
            method: 'POST',
            body: JSON.stringify(data)
        });

        closeModal('park-modal');
        loadEmailParks();
        showSuccess('Email park added and verified successfully!');
    } catch (err) {
        showError(err.message);
    }
}

async function testEmailPark(id) {
    try {
        const result = await api(`/email-parks/${id}/test`, { method: 'POST' });

        if (result.success) {
            showSuccess('SMTP connection successful!');
        } else {
            showError('SMTP connection failed: ' + result.error);
        }
    } catch (err) {
        showError(err.message);
    }
}

async function deleteEmailPark(id) {
    if (!confirm('Are you sure you want to delete this email park?')) return;

    try {
        await api(`/email-parks/${id}`, { method: 'DELETE' });
        loadEmailParks();
        showSuccess('Email park deleted successfully!');
    } catch (err) {
        showError(err.message);
    }
}

// Logs
async function loadLogs() {
    const status = $('#log-status-filter').value;

    try {
        const params = new URLSearchParams();
        if (status) params.append('status', status);

        const result = await api(`/logs?${params}`);
        state.logs = result.data;
        renderLogs();
    } catch (err) {
        showError('Failed to load logs: ' + err.message);
    }
}

$('#log-status-filter').addEventListener('change', loadLogs);

function renderLogs() {
    const container = $('#logs-list');

    if (state.logs.length === 0) {
        container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">📝</div><p>No delivery logs yet.</p></div>';
        return;
    }

    container.innerHTML = state.logs.map(log => {
        const successCount = log.results.filter(r => r.status === 'success').length;
        const totalCount = log.results.length;

        return `
      <div class="data-card" onclick="viewLogDetail('${log.id}')" style="cursor: pointer;">
        <div class="data-card-header">
          <div>
            <div class="data-card-title">${log.endpoint}</div>
            <span class="badge badge-${log.status === 'success' ? 'success' : log.status === 'failed' ? 'error' : 'warning'}">
              ${log.status}
            </span>
          </div>
          <div>${successCount} / ${totalCount} sent</div>
        </div>
        <div class="data-card-meta">
          <div class="meta-item">
            <div class="meta-label">Subject</div>
            <div class="meta-value">${log.subject}</div>
          </div>
          <div class="meta-item">
            <div class="meta-label">Sent At</div>
            <div class="meta-value">${new Date(log.sentAt).toLocaleString()}</div>
          </div>
        </div>
      </div>
    `;
    }).join('');
}

function viewLogDetail(id) {
    const log = state.logs.find(l => l.id === id);
    if (!log) return;

    const content = `
    <div class="modal-header">
      <h2 class="modal-title">Delivery Log</h2>
      <button class="modal-close" onclick="closeModal('log-detail-modal')">×</button>
    </div>
    <div class="modal-body">
      <div class="form-group">
        <div class="form-label">Status</div>
        <span class="badge badge-${log.status === 'success' ? 'success' : log.status === 'failed' ? 'error' : 'warning'}">
          ${log.status}
        </span>
      </div>
      <div class="form-group">
        <div class="form-label">Subject</div>
        <div>${log.subject}</div>
      </div>
      <div class="form-group">
        <div class="form-label">Recipients</div>
        ${log.results.map(r => `
          <div style="margin-bottom: 0.5rem;">
            ${r.to} - <span class="badge badge-${r.status === 'success' ? 'success' : 'error'}">${r.status}</span>
            ${r.error ? `<br><small style="color: var(--error);">${r.error}</small>` : ''}
          </div>
        `).join('')}
      </div>
      <div class="form-group">
        <div class="form-label">Payload Sample</div>
        <div class="code-block">${JSON.stringify(log.payloadSample, null, 2)}</div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary" onclick="closeModal('log-detail-modal')">Close</button>
    </div>
  `;

    showModal('log-detail-modal', content);
}
