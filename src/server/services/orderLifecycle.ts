export type OrderStatus = 'PLACED' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'VERIFIED';

const COMPANY_ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PLACED: ['PROCESSING', 'SHIPPED'],
  PROCESSING: ['SHIPPED'],
  SHIPPED: [],
  DELIVERED: [],
  VERIFIED: [],
};

export function canCompanyTransitionOrder(current: OrderStatus, next: OrderStatus): boolean {
  return COMPANY_ALLOWED_TRANSITIONS[current]?.includes(next) ?? false;
}

export function canCustomerConfirmDelivery(current: OrderStatus): boolean {
  return current === 'SHIPPED';
}

export function isOrderEligibleForVerification(current: OrderStatus): boolean {
  return current === 'DELIVERED' || current === 'VERIFIED';
}
