export interface LogisticsDispatchRequest {
  shipmentNumber: string;
  pickupLocation: string;
  deliveryAddress: string;
  carrierName: string;
}

export interface LogisticsDispatchResult {
  externalTrackingId: string | null;
  mode: 'Manual' | 'Pending Configuration';
}

export interface LogisticsAdapter {
  readonly providerName: string;
  readonly state: 'Pending Configuration' | 'Live';
  registerDispatch(req: LogisticsDispatchRequest): Promise<LogisticsDispatchResult>;
}

export class ManualLogisticsAdapter implements LogisticsAdapter {
  public readonly providerName = 'Manual Dispatcher Workflow';
  public readonly state = 'Pending Configuration' as const;

  public async registerDispatch(_req: LogisticsDispatchRequest): Promise<LogisticsDispatchResult> {
    return {
      externalTrackingId: null,
      mode: 'Manual',
    };
  }
}

export const logisticsAdapter = new ManualLogisticsAdapter();
