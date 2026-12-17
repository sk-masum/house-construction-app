interface RetailerSummary {
  name: string;
  count: number;
  totalPrice: number;
  totalPaid: number;
  dueAmount: number;
}

interface MaterialSummary {
  name: string;
  count: number;
  totalPrice: number;
  totalQty: number;
}

type MaterialViewType = 'retailer' | 'material';

export function isDeliveryPerUnit(name: string | null | undefined): boolean {
  const normalized = name?.trim().toLowerCase();
  return normalized === 'sand' || normalized === 'stone';
}

export type { RetailerSummary, MaterialSummary, MaterialViewType };
