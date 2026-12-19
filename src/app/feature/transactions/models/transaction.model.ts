import { PartyOption } from '../../../core/services/transaction.service';

interface ReceiverSummary {
  partyId: number;
  name: string;
  count: number;
  totalAmountPaise: number;
}

interface ReceiverOption {
  partyId: number;
  name: string;
  group: PartyOption['group'];
}

export type { ReceiverSummary, ReceiverOption };
