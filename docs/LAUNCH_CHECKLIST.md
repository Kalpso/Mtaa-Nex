# MTAANEX Production Launch Checklist

Before promoting MTAANEX from Sandbox / MVP staging to live Kenyan commercial operations:

1. **Database & Backups**
   - [ ] Provision managed PostgreSQL (replacing single-node SQLite `data/mtaanex.db` if running multiple instances) with automated daily point-in-time recovery backups.
   - [ ] Configure private object storage (GCS/S3 with private IAM bucket + short-lived signed URLs) for `verification_documents`.

2. **M-Pesa Daraja Production Cutover**
   - [ ] Complete Safaricom Daraja Go-Live verification and Paybill/Till C2B/STK Push approval.
   - [ ] Populate production `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, `MPESA_CALLBACK_SECRET`, and switch `integration_connections.mpesa_daraja.state` to `Live`.
   - [ ] Restrict callback endpoint to Safaricom source IP ranges + high-entropy callback token.

3. **Transactional Email & Alerts**
   - [ ] Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` with SPF/DKIM/DMARC verified on `mtaanex.africa`.
   - [ ] Remove local invite token return fallback once SMTP delivery is live.

4. **Security & Governance**
   - [ ] Set a strong `ADMIN_BOOTSTRAP_PASSCODE` in production secrets and provision initial platform admin/support accounts.
   - [ ] Complete Kenya Data Protection Act (2019) legal review and replace draft Privacy Policy & Terms of Service modal copy with counsel-approved documents.
   - [ ] Configure external billing provider and commercial invoices before charging `GROWTH` / `PROFESSIONAL` / `ENTERPRISE` subscriptions.
   - [ ] Enable HTTPS/TLS termination at load balancer and configure centralized log aggregation & alerting.
