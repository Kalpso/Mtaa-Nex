import crypto from 'node:crypto';

export type ProviderPaymentStatus = 'Initiated' | 'Pending' | 'Confirmed' | 'Failed' | 'Reversed';

export interface PaymentInitiateInput {
  paymentId: string;
  amountMinor: number;
  currency: string;
  phoneNumber?: string;
  accountReference: string;
  externalReference?: string;
}

export interface PaymentInitiateResult {
  provider: string;
  status: ProviderPaymentStatus;
  checkoutRequestId: string;
  providerReceipt?: string;
  isSandbox: boolean;
  message: string;
}

export interface PaymentCallbackPayload {
  checkoutRequestId: string;
  resultCode: number;
  amountMinor: number;
  currency: string;
  receiptNumber?: string;
  rawSummary: string;
}

export interface PaymentAdapter {
  readonly providerKey: string;
  readonly state: 'Sandbox' | 'Pending Configuration' | 'Live';
  initiate(input: PaymentInitiateInput): Promise<PaymentInitiateResult>;
  verifyCallback(tokenParam: string, body: unknown): PaymentCallbackPayload | null;
  queryStatus(checkoutRequestId: string): Promise<{ status: ProviderPaymentStatus; receiptNumber?: string }>;
  reverse(providerReceipt: string, amountMinor: number, reason: string): Promise<{ reversed: boolean; reference: string }>;
  mapProviderStatus(rawCode: number | string): ProviderPaymentStatus;
}

export class MpesaSandboxAdapter implements PaymentAdapter {
  public readonly providerKey = 'mpesa_sandbox';
  public readonly state = 'Sandbox' as const;

  public getCallbackSecret(): string {
    return process.env.MPESA_CALLBACK_SECRET?.trim() || 'sandbox-dev-callback-secret';
  }

  public async initiate(input: PaymentInitiateInput): Promise<PaymentInitiateResult> {
    const checkoutRequestId = `ws_CO_SANDBOX_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    return {
      provider: this.providerKey,
      status: 'Pending',
      checkoutRequestId,
      isSandbox: true,
      message: `M-Pesa Daraja Sandbox STK request queued (${checkoutRequestId}). Confirm via sandbox callback or status check.`,
    };
  }

  public verifyCallback(tokenParam: string, body: unknown): PaymentCallbackPayload | null {
    const expected = this.getCallbackSecret();
    const tokenBuf = Buffer.from(tokenParam);
    const expectedBuf = Buffer.from(expected);
    if (tokenBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(tokenBuf, expectedBuf)) {
      return null;
    }

    if (!body || typeof body !== 'object') return null;
    const record = body as Record<string, unknown>;
    const checkoutRequestId = typeof record.checkoutRequestId === 'string' ? record.checkoutRequestId : '';
    const resultCode = typeof record.resultCode === 'number' ? record.resultCode : -1;
    const amountMinor = typeof record.amountMinor === 'number' ? record.amountMinor : -1;
    const currency = typeof record.currency === 'string' ? record.currency.toUpperCase() : 'KES';
    const receiptNumber = typeof record.receiptNumber === 'string' ? record.receiptNumber : undefined;

    if (!checkoutRequestId || amountMinor <= 0) return null;

    return {
      checkoutRequestId,
      resultCode,
      amountMinor,
      currency,
      receiptNumber,
      rawSummary: `Daraja sandbox callback ResultCode=${resultCode} Ref=${receiptNumber ?? 'none'}`,
    };
  }

  public async queryStatus(checkoutRequestId: string): Promise<{ status: ProviderPaymentStatus; receiptNumber?: string }> {
    return {
      status: 'Confirmed',
      receiptNumber: `SBX${checkoutRequestId.slice(-8).toUpperCase()}`,
    };
  }

  public async reverse(providerReceipt: string, _amountMinor: number, _reason: string): Promise<{ reversed: boolean; reference: string }> {
    return {
      reversed: true,
      reference: `REV-SBX-${providerReceipt}`,
    };
  }

  public mapProviderStatus(rawCode: number | string): ProviderPaymentStatus {
    if (rawCode === 0 || rawCode === '0' || rawCode === 'CONFIRMED') return 'Confirmed';
    if (rawCode === 'REVERSED') return 'Reversed';
    if (rawCode === 'PENDING') return 'Pending';
    return 'Failed';
  }
}

export class ManualReferenceAdapter implements PaymentAdapter {
  public readonly providerKey = 'manual_reference';
  public readonly state = 'Sandbox' as const;

  public async initiate(input: PaymentInitiateInput): Promise<PaymentInitiateResult> {
    const checkoutRequestId = `MAN_${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    return {
      provider: this.providerKey,
      status: 'Pending',
      checkoutRequestId,
      providerReceipt: input.externalReference,
      isSandbox: true,
      message: 'Manual payment reference recorded. Awaiting reconciliation verification.',
    };
  }

  public verifyCallback(): PaymentCallbackPayload | null {
    return null;
  }

  public async queryStatus(checkoutRequestId: string): Promise<{ status: ProviderPaymentStatus; receiptNumber?: string }> {
    return { status: 'Pending', receiptNumber: checkoutRequestId };
  }

  public async reverse(providerReceipt: string): Promise<{ reversed: boolean; reference: string }> {
    return { reversed: true, reference: `REV-MAN-${providerReceipt}` };
  }

  public mapProviderStatus(rawCode: number | string): ProviderPaymentStatus {
    return rawCode === 'CONFIRMED' ? 'Confirmed' : 'Pending';
  }
}

export const mpesaSandboxAdapter = new MpesaSandboxAdapter();
export const manualReferenceAdapter = new ManualReferenceAdapter();

export function getPaymentAdapter(method: 'mpesa_sandbox' | 'bank_reference' | 'cash_reference'): PaymentAdapter {
  if (method === 'mpesa_sandbox') {
    return mpesaSandboxAdapter;
  }
  return manualReferenceAdapter;
}
