import type { Material } from '../../../core/services/material.service';

interface RetailerSummary {
  retailerId: number;
  name: string;
  count: number;
  totalPricePaise: number;
  totalPaidPaise: number;
  dueAmountPaise: number;
}

interface MaterialSummary {
  materialId: number;
  name: string;
  count: number;
  totalPricePaise: number;
  totalQtyMilli: number;
  totalQty: number;
}

type MaterialViewType = 'retailer' | 'material';

interface MaterialDetailRequest {
  id: number;
  name: string;
  type: MaterialViewType;
}

interface MaterialDetailGroup {
  key: number;
  materialName: string;
  totalQtyMilli: number;
  totalQty: number;
  totalPricePaise: number;
  logsCount: number;
  items: Material[];
}

export type {
  RetailerSummary,
  MaterialSummary,
  MaterialViewType,
  MaterialDetailRequest,
  MaterialDetailGroup,
};
