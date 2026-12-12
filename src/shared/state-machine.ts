export const ORDER_STATUSES = [
  'Draft',
  'Submitted',
  'Accepted',
  'Rejected',
  'Cancelled',
  'Processing',
  'Partially Fulfilled',
  'Dispatched',
  'Delivered',
  'Completed',
  'Disputed',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type OrderActorParty = 'buyer' | 'supplier' | 'logistics' | 'admin';

export interface OrderTransitionRule {
  from: OrderStatus;
  to: OrderStatus;
  allowedParties: readonly OrderActorParty[];
  requiresReason: boolean;
}

export const ORDER_TRANSITION_TABLE: readonly OrderTransitionRule[] = [
  { from: 'Draft', to: 'Submitted', allowedParties: ['buyer'], requiresReason: false },
  { from: 'Draft', to: 'Cancelled', allowedParties: ['buyer'], requiresReason: false },
  { from: 'Submitted', to: 'Accepted', allowedParties: ['supplier'], requiresReason: false },
  { from: 'Submitted', to: 'Rejected', allowedParties: ['supplier'], requiresReason: true },
  { from: 'Submitted', to: 'Cancelled', allowedParties: ['buyer'], requiresReason: false },
  { from: 'Accepted', to: 'Processing', allowedParties: ['supplier'], requiresReason: false },
  { from: 'Accepted', to: 'Cancelled', allowedParties: ['buyer', 'supplier'], requiresReason: true },
  { from: 'Processing', to: 'Dispatched', allowedParties: ['supplier'], requiresReason: false },
  { from: 'Processing', to: 'Partially Fulfilled', allowedParties: ['supplier'], requiresReason: false },
  { from: 'Partially Fulfilled', to: 'Dispatched', allowedParties: ['supplier'], requiresReason: false },
  { from: 'Partially Fulfilled', to: 'Completed', allowedParties: ['buyer'], requiresReason: false },
  { from: 'Dispatched', to: 'Delivered', allowedParties: ['supplier', 'logistics', 'buyer'], requiresReason: false },
  { from: 'Delivered', to: 'Completed', allowedParties: ['buyer', 'admin'], requiresReason: false },
  { from: 'Dispatched', to: 'Disputed', allowedParties: ['buyer'], requiresReason: true },
  { from: 'Delivered', to: 'Disputed', allowedParties: ['buyer'], requiresReason: true },
  { from: 'Disputed', to: 'Completed', allowedParties: ['admin', 'buyer'], requiresReason: true },
  { from: 'Disputed', to: 'Cancelled', allowedParties: ['admin', 'supplier'], requiresReason: true },
];

export interface TransitionValidationResult {
  allowed: boolean;
  requiresReason: boolean;
  error?: string;
}

export function validateOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
  party: OrderActorParty,
  reason?: string
): TransitionValidationResult {
  const rule = ORDER_TRANSITION_TABLE.find((r) => r.from === from && r.to === to);
  if (!rule) {
    return {
      allowed: false,
      requiresReason: false,
      error: `Transition from "${from}" to "${to}" is not permitted by the order state machine.`,
    };
  }
  if (!rule.allowedParties.includes(party)) {
    return {
      allowed: false,
      requiresReason: rule.requiresReason,
      error: `Party "${party}" is not authorised to transition an order from "${from}" to "${to}".`,
    };
  }
  if (rule.requiresReason && (!reason || reason.trim().length < 3)) {
    return {
      allowed: false,
      requiresReason: true,
      error: `A reason (at least 3 characters) is required when transitioning from "${from}" to "${to}".`,
    };
  }
  return { allowed: true, requiresReason: rule.requiresReason };
}

export function getAvailableOrderTransitions(
  currentStatus: OrderStatus,
  party: OrderActorParty
): OrderTransitionRule[] {
  return ORDER_TRANSITION_TABLE.filter(
    (r) => r.from === currentStatus && r.allowedParties.includes(party)
  );
}
