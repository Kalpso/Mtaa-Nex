export type PlanCode = 'STARTER' | 'GROWTH' | 'PROFESSIONAL' | 'ENTERPRISE';

export interface SubscriptionPlanConfig {
  code: PlanCode;
  name: string;
  tagline: string;
  priceMinor: number | null; // null = custom pricing
  currency: string;
  interval: 'month' | 'custom';
  limits: {
    maxBranches: number;
    maxTeamMembers: number;
    maxMonthlyOrders: number;
    apiAccess: boolean;
    advancedAnalytics: boolean;
    multiOrgConsolidation: boolean;
  };
  features: string[];
}

export const SUBSCRIPTION_PLANS: Record<PlanCode, SubscriptionPlanConfig> = {
  STARTER: {
    code: 'STARTER',
    name: 'Starter',
    tagline: 'For single-site shops and emerging suppliers',
    priceMinor: 0,
    currency: 'KES',
    interval: 'month',
    limits: {
      maxBranches: 1,
      maxTeamMembers: 3,
      maxMonthlyOrders: 50,
      apiAccess: false,
      advancedAnalytics: false,
      multiOrgConsolidation: false,
    },
    features: [
      '1 branch location',
      'Up to 3 team members',
      'Up to 50 purchase orders per month',
      'Supplier directory & RFQ workflows',
      'Immutable stock movement ledger',
    ],
  },
  GROWTH: {
    code: 'GROWTH',
    name: 'Growth',
    tagline: 'For growing wholesalers and multi-branch retailers',
    priceMinor: 149900, // KSh 1,499.00
    currency: 'KES',
    interval: 'month',
    limits: {
      maxBranches: 5,
      maxTeamMembers: 15,
      maxMonthlyOrders: 500,
      apiAccess: false,
      advancedAnalytics: true,
      multiOrgConsolidation: false,
    },
    features: [
      'Up to 5 branch locations',
      'Up to 15 team members with custom Staff permissions',
      'Up to 500 purchase orders per month',
      'Branch-to-branch stock transfers',
      'Invoice ageing & payment reconciliation',
    ],
  },
  PROFESSIONAL: {
    code: 'PROFESSIONAL',
    name: 'Professional',
    tagline: 'For regional distributors and high-volume supply chains',
    priceMinor: 499900, // KSh 4,999.00
    currency: 'KES',
    interval: 'month',
    limits: {
      maxBranches: 25,
      maxTeamMembers: 60,
      maxMonthlyOrders: 5000,
      apiAccess: true,
      advancedAnalytics: true,
      multiOrgConsolidation: true,
    },
    features: [
      'Up to 25 branches & warehouses',
      'Up to 60 team members',
      'Up to 5,000 purchase orders per month',
      'API client credentials & webhook access',
      'Full Insight analytics & CSV exports',
    ],
  },
  ENTERPRISE: {
    code: 'ENTERPRISE',
    name: 'Enterprise',
    tagline: 'For national FMCG networks and institutional buyers',
    priceMinor: null,
    currency: 'KES',
    interval: 'custom',
    limits: {
      maxBranches: 999,
      maxTeamMembers: 999,
      maxMonthlyOrders: 999999,
      apiAccess: true,
      advancedAnalytics: true,
      multiOrgConsolidation: true,
    },
    features: [
      'Unlimited branches & regional markets',
      'Dedicated ERP & accounting adapter integration',
      'Custom SLA & onboarding support',
      'Multi-entity procurement governance',
    ],
  },
};
