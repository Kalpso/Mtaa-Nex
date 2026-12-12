import { z } from 'zod';
import { UNITS_OF_MEASURE } from './units.ts';
import { ORG_PERMISSIONS, ORG_ROLES } from './permissions.ts';
import { ORDER_STATUSES } from './state-machine.ts';

export const ORG_TYPES = [
  'Retailer/Buyer',
  'Supplier',
  'Distributor',
  'Logistics Provider',
  'Enterprise Organisation',
] as const;

export const VERIFICATION_STATUSES = [
  'Pending',
  'Approved',
  'Rejected',
  'Suspended',
  'Resubmission Required',
] as const;

export const SHIPMENT_STATUSES = [
  'Requested',
  'Assigned',
  'Picked Up',
  'In Transit',
  'Out for Delivery',
  'Delivered',
  'Failed',
  'Returned',
] as const;

export const INVOICE_STATUSES = [
  'Draft',
  'Issued',
  'Partially Paid',
  'Paid',
  'Overdue',
  'Void',
] as const;

export const PAYMENT_STATUSES = [
  'Initiated',
  'Pending',
  'Confirmed',
  'Failed',
  'Reversed',
  'Refunded',
] as const;

export const STOCK_MOVEMENT_TYPES = [
  'receipt',
  'issue',
  'adjustment',
  'transfer_out',
  'transfer_in',
  'reservation',
  'release',
  'return',
] as const;

export const kenyanPhoneRegex = /^(\+254|0)(7|1)\d{8}$|^\+\d{9,15}$/;

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email address required').max(160).toLowerCase(),
  phone: z.string().trim().regex(kenyanPhoneRegex, 'Enter a valid +254 or international phone number').optional().or(z.literal('')),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email address required').max(160).toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128),
});

export const createOrgSchema = z.object({
  name: z.string().trim().min(2, 'Organisation name is required').max(140),
  orgType: z.enum(ORG_TYPES),
  businessCategory: z.string().trim().min(2).max(80),
  countryCode: z.enum(['KE', 'UG', 'TZ', 'RW']).default('KE'),
  currency: z.enum(['KES', 'UGX', 'TZS', 'RWF']).default('KES'),
  contactEmail: z.string().trim().email().max(160),
  contactPhone: z.string().trim().regex(kenyanPhoneRegex, 'Valid phone number required'),
  registrationNumber: z.string().trim().min(2, 'Business registration number is required').max(80),
  taxPin: z.string().trim().max(40).optional().or(z.literal('')),
  region: z.string().trim().min(2, 'Region / county is required').max(80),
  isBuyer: z.boolean().default(true),
  isSupplier: z.boolean().default(false),
});

export const updateOrgSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  businessCategory: z.string().trim().min(2).max(80).optional(),
  contactEmail: z.string().trim().email().max(160).optional(),
  contactPhone: z.string().trim().regex(kenyanPhoneRegex).optional(),
  registrationNumber: z.string().trim().min(2).max(80).optional(),
  taxPin: z.string().trim().max(40).optional(),
  region: z.string().trim().min(2).max(80).optional(),
  isBuyer: z.boolean().optional(),
  isSupplier: z.boolean().optional(),
  allowNegativeStock: z.boolean().optional(),
});

export const createBranchSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(20).toUpperCase(),
  region: z.string().trim().min(2).max(80),
  address: z.string().trim().min(3).max(200),
  phone: z.string().trim().regex(kenyanPhoneRegex).optional().or(z.literal('')),
});

export const createInviteSchema = z.object({
  email: z.string().trim().email().max(160).toLowerCase(),
  role: z.enum(['manager', 'staff']),
  expiresInHours: z.number().int().min(1).max(168).default(72),
  customPermissions: z
    .object({
      grant: z.array(z.enum(ORG_PERMISSIONS)).optional(),
      revoke: z.array(z.enum(ORG_PERMISSIONS)).optional(),
    })
    .optional(),
});

export const updateMemberPermissionsSchema = z.object({
  role: z.enum(ORG_ROLES).optional(),
  grant: z.array(z.enum(ORG_PERMISSIONS)).default([]),
  revoke: z.array(z.enum(ORG_PERMISSIONS)).default([]),
});

export const verificationDecisionSchema = z.object({
  status: z.enum(['Approved', 'Rejected', 'Suspended', 'Resubmission Required']),
  reason: z.string().trim().min(5, 'Audit reason is required (min 5 chars)').max(500),
});

export const createProductSchema = z.object({
  sku: z.string().trim().min(2).max(60),
  name: z.string().trim().min(2).max(140),
  category: z.string().trim().min(2).max(80),
  description: z.string().trim().max(600).default(''),
  unit: z.enum(UNITS_OF_MEASURE),
  moqMilli: z.number().int().positive().max(1_000_000_000),
  unitPriceMinor: z.number().int().positive().max(10_000_000_000),
  currency: z.enum(['KES', 'UGX', 'TZS', 'RWF']).default('KES'),
  availableStockMilli: z.number().int().min(0).max(1_000_000_000).default(0),
  bulkTiers: z
    .array(
      z.object({
        minQtyMilli: z.number().int().positive(),
        unitPriceMinor: z.number().int().positive(),
      })
    )
    .max(10)
    .default([]),
  isPublished: z.boolean().default(true),
});

export const createRfqSchema = z.object({
  title: z.string().trim().min(3).max(160),
  deadline: z.string().trim().min(8).max(40),
  notes: z.string().trim().max(800).default(''),
  branchId: z.string().trim().min(1),
  invitedSupplierOrgIds: z.array(z.string().trim().min(1)).min(1).max(20),
  items: z
    .array(
      z.object({
        productId: z.string().trim().optional(),
        itemName: z.string().trim().min(2).max(140),
        unit: z.enum(UNITS_OF_MEASURE),
        qtyMilli: z.number().int().positive(),
      })
    )
    .min(1)
    .max(50),
  saveAsDraft: z.boolean().default(false),
});

export const submitQuotationSchema = z.object({
  rfqId: z.string().trim().min(1),
  validUntil: z.string().trim().min(8).max(40),
  leadTimeDays: z.number().int().min(0).max(365),
  notes: z.string().trim().max(800).default(''),
  items: z
    .array(
      z.object({
        rfqItemId: z.string().trim().min(1),
        unitPriceMinor: z.number().int().positive(),
        availableQtyMilli: z.number().int().min(0),
      })
    )
    .min(1),
});

export const createPurchaseOrderSchema = z.object({
  supplierOrgId: z.string().trim().min(1),
  branchId: z.string().trim().min(1),
  quotationId: z.string().trim().optional(),
  notes: z.string().trim().max(800).default(''),
  submitImmediately: z.boolean().default(false),
  items: z
    .array(
      z.object({
        productId: z.string().trim().optional(),
        itemName: z.string().trim().min(2).max(140),
        unit: z.enum(UNITS_OF_MEASURE),
        qtyMilli: z.number().int().positive(),
        unitPriceMinor: z.number().int().positive(),
      })
    )
    .min(1)
    .max(100),
});

export const orderTransitionSchema = z.object({
  toStatus: z.enum(ORDER_STATUSES),
  reason: z.string().trim().max(500).optional(),
});

export const stockMovementSchema = z.object({
  branchId: z.string().trim().min(1),
  productId: z.string().trim().min(1),
  movementType: z.enum(['receipt', 'issue', 'adjustment', 'return']),
  qtyDeltaMilli: z.number().int().refine((v) => v !== 0, 'Quantity change cannot be zero'),
  unitCostMinor: z.number().int().min(0).optional(),
  reorderThresholdMilli: z.number().int().min(0).optional(),
  reason: z.string().trim().min(3, 'Movement reason is required').max(300),
  referenceType: z.string().trim().max(40).optional(),
  referenceId: z.string().trim().max(80).optional(),
});

export const stockTransferSchema = z.object({
  fromBranchId: z.string().trim().min(1),
  toBranchId: z.string().trim().min(1),
  productId: z.string().trim().min(1),
  qtyMilli: z.number().int().positive(),
  notes: z.string().trim().max(300).default(''),
});

export const receivePoGoodsSchema = z.object({
  branchId: z.string().trim().min(1),
  items: z
    .array(
      z.object({
        poItemId: z.string().trim().min(1),
        receivedQtyMilli: z.number().int().positive(),
      })
    )
    .min(1),
  notes: z.string().trim().max(300).default(''),
});

export const inventoryCountSchema = z.object({
  branchId: z.string().trim().min(1),
  productId: z.string().trim().min(1),
  countedQtyMilli: z.number().int().min(0),
  reason: z.string().trim().min(3).max(300),
  applyAdjustment: z.boolean().default(true),
});

export const createShipmentSchema = z.object({
  purchaseOrderId: z.string().trim().min(1),
  carrierName: z.string().trim().min(2).max(120),
  driverName: z.string().trim().max(100).default(''),
  driverPhone: z.string().trim().max(30).default(''),
  vehiclePlate: z.string().trim().max(30).default(''),
  pickupLocation: z.string().trim().min(2).max(200),
  deliveryAddress: z.string().trim().min(2).max(200),
  estimatedWindow: z.string().trim().max(100).optional(),
  estimatedWindowSource: z.string().trim().max(100).optional(),
});

export const shipmentEventSchema = z.object({
  status: z.enum(SHIPMENT_STATUSES),
  locationNote: z.string().trim().max(160).default(''),
  notes: z.string().trim().min(2).max(400),
  reasonCode: z.string().trim().max(60).optional(),
  recipientName: z.string().trim().max(120).optional(),
  signatureText: z.string().trim().max(120).optional(),
});

export const generateInvoiceSchema = z.object({
  purchaseOrderId: z.string().trim().min(1),
  dueDays: z.number().int().min(0).max(180).default(14),
  taxRateBps: z.number().int().min(0).max(5000).default(1600),
  issueImmediately: z.boolean().default(true),
});

export const initiatePaymentSchema = z.object({
  invoiceId: z.string().trim().min(1),
  method: z.enum(['mpesa_sandbox', 'bank_reference', 'cash_reference']),
  amountMinor: z.number().int().positive(),
  phoneNumber: z.string().trim().regex(kenyanPhoneRegex).optional(),
  externalReference: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(300).optional(),
});

export const reconcilePaymentSchema = z.object({
  paymentId: z.string().trim().min(1),
  invoiceId: z.string().trim().min(1),
  status: z.enum(['matched', 'partially_matched', 'unmatched', 'disputed']),
  reason: z.string().trim().min(3, 'Reconciliation audit reason required').max(400),
});

export const refundPaymentSchema = z.object({
  paymentId: z.string().trim().min(1),
  amountMinor: z.number().int().positive(),
  reason: z.string().trim().min(3).max(400),
});

export const subscriptionChangeSchema = z.object({
  planCode: z.enum(['STARTER', 'GROWTH', 'PROFESSIONAL', 'ENTERPRISE']),
  reason: z.string().trim().max(300).default('Self-service plan selection'),
});

export const demoLeadSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  businessName: z.string().trim().min(2).max(140),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().regex(kenyanPhoneRegex, 'Enter a valid Kenyan or East African phone number'),
  orgType: z.enum(ORG_TYPES),
  monthlyVolumeNote: z.string().trim().max(240).default(''),
  website: z.string().max(0).optional(), // honeypot spam field
});

export const supportTicketSchema = z.object({
  subject: z.string().trim().min(3).max(140),
  category: z.enum(['Verification', 'Procurement', 'Inventory', 'Logistics', 'Payments', 'Account']),
  description: z.string().trim().min(5).max(1000),
});

export const disputeSchema = z.object({
  entityType: z.enum(['order', 'shipment', 'invoice']),
  entityId: z.string().trim().min(1),
  reason: z.string().trim().min(5).max(600),
});

export const resolveDisputeSchema = z.object({
  resolution: z.enum(['Resolved in Buyer Favour', 'Resolved in Supplier Favour', 'Mutual Settlement', 'Closed']),
  reason: z.string().trim().min(5).max(600),
});
