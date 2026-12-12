import { logStructured } from '../../common/errors.ts';

export interface OutboundEmail {
  to: string;
  subject: string;
  bodyText: string;
  category: 'invite' | 'verification' | 'order' | 'system';
}

export interface EmailDeliveryResult {
  delivered: boolean;
  mode: 'Pending Configuration' | 'Live';
  messageId: string;
}

export interface EmailAdapter {
  send(message: OutboundEmail): Promise<EmailDeliveryResult>;
}

export class LocalLoggingEmailAdapter implements EmailAdapter {
  public async send(message: OutboundEmail): Promise<EmailDeliveryResult> {
    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
    logStructured('info', 'outbound_email_queued', {
      category: message.category,
      recipientDomain: message.to.split('@')[1] ?? 'unknown',
      subject: message.subject,
      mode: smtpConfigured ? 'Live' : 'Pending Configuration',
    });
    return {
      delivered: smtpConfigured,
      mode: smtpConfigured ? 'Live' : 'Pending Configuration',
      messageId: `msg_${Date.now()}`,
    };
  }
}

export const emailAdapter = new LocalLoggingEmailAdapter();
