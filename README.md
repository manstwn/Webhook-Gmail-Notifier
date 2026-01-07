# Webhook-to-Email Application

A self-hosted Node.js application that receives JSON webhooks and sends templated emails using parked SMTP identities.

## Features

- 📥 **Webhook Receiver**: Accept JSON webhooks at custom endpoints
- 📧 **Email Sending**: Send templated emails via SMTP
- 🎨 **Handlebars Templates**: Use powerful templating for email subject and body
- 🔐 **PIN Authentication**: Secure admin dashboard with PIN login
- 🏞️ **Email Parks**: Manage multiple SMTP identities
- 📊 **Delivery Logs**: Track all email deliveries with detailed logs
- 🔒 **HMAC Verification**: Optional webhook signature verification
- 💾 **File-based Storage**: Simple JSON file storage (no database required)

## Quick Start

### 1. Installation

```bash
npm install
```

### 2. Environment Setup

Copy the example environment file:

```bash
copy .env.example .env
```

Edit `.env` and set your `SESSION_SECRET`.

### 3. Initialize PIN

Create your admin PIN:

```bash
npm run init-pin
```

### 4. Start Server

```bash
npm start
```

Or for development with auto-reload:

```bash
npm run dev
```

The application will start on `http://localhost:3000`.

## Usage

### Admin Dashboard

1. Open `http://localhost:3000` in your browser
2. Login with your PIN
3. Add an Email Park (SMTP configuration)
4. Create a Webhook
5. Copy the webhook URL and use it in your applications

### Creating a Webhook

1. Go to **Webhooks** → **Create Webhook**
2. Fill in:
   - **Name**: Descriptive name for this webhook
   - **Endpoint**: Custom path (or leave empty to auto-generate)
   - **Recipient Path**: JSON path to extract email addresses (e.g., `data.emails`)
   - **From**: Select an Email Park
   - **Subject Template**: Use Handlebars syntax (e.g., `Order {{order.id}} shipped`)
   - **Body Template**: Email body with Handlebars variables
3. Save

### Sending Test Webhook

Use curl or any HTTP client:

```bash
curl -X POST http://localhost:3000/webhook/YOUR_ENDPOINT \\
  -H "Content-Type: application/json" \\
  -d '{
    "order": { "id": "123" },
    "customer": { "name": "John" },
    "data": { "emails": ["test@example.com"] }
  }'
```

### Template Syntax

Use Handlebars templates:

- Variables: `{{variable}}`
- Nested: `{{user.email}}`
- Loops: `{{#each items}}...{{/each}}`
- Conditionals: `{{#if condition}}...{{/if}}`

## Project Structure

```
/webhook-mailer
  /lib
    storage.js      # File storage utilities
    templater.js    # Handlebars template engine
    mailer.js       # Nodemailer wrapper
    auth.js         # PIN authentication
    hmac.js         # HMAC signature verification
  /routes
    webhook.js      # Public webhook endpoint
    admin.js        # Admin API routes
  /public
    index.html      # Dashboard UI
    styles.css      # Styles
    app.js          # Frontend JS
  /scripts
    init-pin.js     # PIN initialization script
  /data
    pin.json        # PIN hash
    webhooks.json   # Webhook configurations
    email_parks.json # SMTP identities
    deliveries.json # Delivery logs
  server.js         # Main Express server
```

## API Endpoints

### Public

- `POST /webhook/:endpoint` - Receive webhook

### Admin (requires authentication)

- `POST /api/login` - Login with PIN
- `POST /api/logout` - Logout
- `GET /api/webhooks` - List webhooks
- `POST /api/webhooks` - Create webhook
- `PUT /api/webhooks/:id` - Update webhook
- `DELETE /api/webhooks/:id` - Delete webhook
- `POST /api/webhooks/:id/test` - Test webhook
- `GET /api/email-parks` - List email parks
- `POST /api/email-parks` - Create email park
- `DELETE /api/email-parks/:id` - Delete email park
- `GET /api/logs` - Get delivery logs
- `GET /api/stats` - Get statistics

## Security

- **PIN Protection**: Admin dashboard protected with bcrypt-hashed PIN
- **HMAC Signatures**: Optional webhook signature verification
- **Session Management**: Secure HTTP-only cookies
- Recommended: Use HTTPS in production (nginx reverse proxy)

## Deployment

### Basic Deployment

1. Install dependencies
2. Set up `.env` with production values
3. Initialize PIN
4. Use PM2 for process management:

```bash
npm install -g pm2
pm2 start server.js --name webhook-mailer
pm2 save
pm2 startup
```

### Data Backup

The `data/` directory contains all your configuration and logs. Back it up regularly:

```bash
# Manual backup
cp -r data/ backup-$(date +%Y%m%d)/

# Or use a cron job for automatic backups
```

## License

MIT
