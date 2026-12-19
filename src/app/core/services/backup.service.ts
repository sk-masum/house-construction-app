import { Injectable } from '@angular/core';
import { CoreDbService } from './core-db.service';
import { ensureLookup, GENERAL_CATEGORY } from './lookup.service';
import { DeliveryMode } from './material.service';
import { ProjectService } from './project.service';
import {
  MAX_AMOUNT_PAISE,
  MAX_QUANTITY_MILLI,
  MAX_RATE_PAISE,
} from '../money';

/**
 * Portable project backup, format version 3. It describes the materials, retailers, service
 * provider and parties a project uses by name and role, referenced through arbitrary keys that
 * are local to the file. It never contains database IDs, so it imports into any database.
 * Versions 1 and 2 (names, rupee amounts) are still accepted.
 */
interface BackupParty {
  key: string;
  name: string;
}

interface BackupRetailer extends BackupParty {
  category: string;
  phone: string | null;
  defaultDeliveryPaise: number;
}

interface BackupContractor extends BackupParty {
  category: string;
  phone: string | null;
  defaultRatePaise: number;
}

interface BackupMaterial {
  key: string;
  name: string;
  defaultPricePaise: number;
  deliveryMode: DeliveryMode;
}

interface PortableBackup {
  formatVersion: 3;
  currency: 'INR';
  moneyUnit: 'paise';
  quantityScale: 1000;
  exportedAt: string;
  project: {
    name: string;
    contractorKey: string;
    serviceType: string;
    serviceProviderCategory: string;
    serviceRatePaise: number;
    serviceQtyMilli: number;
    totalServiceChargePaise: number;
  };
  retailers: BackupRetailer[];
  contractors: BackupContractor[];
  providers: BackupParty[];
  otherReceivers: BackupParty[];
  materials: BackupMaterial[];
  estimations: {
    materialKey: string;
    unit: string;
    quantityMilli: number;
    unitPricePaise: number;
    totalCostPaise: number;
  }[];
  purchases: {
    materialKey: string;
    retailerKey: string;
    quantityMilli: number;
    unitPricePaise: number;
    deliveryChargePaise: number;
    totalPricePaise: number;
    deliveryDate: string;
  }[];
  transactions: {
    providerKey: string;
    receiverKey: string;
    amountPaise: number;
    dateTime: string;
  }[];
}

export type ImportEntityKind = 'retailer' | 'contractor' | 'provider' | 'receiver' | 'material';

/** An item of the file that may already exist in this database. The user decides how to resolve it. */
export interface ImportConflict {
  key: string;
  kind: ImportEntityKind;
  name: string;
  matches: { id: number; name: string }[];
  /** `create` makes a separate new identity, a number links to the existing one with that ID. */
  resolution: 'create' | number | null;
  /** Materials share one catalog entry per name, so they can only be linked. */
  linkOnly: boolean;
}

export interface ImportPlan {
  backup: PortableBackup;
  conflicts: ImportConflict[];
}

// ---- helpers -----------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Invalid backup: "${key}" must be a non-empty string.`);
  }
  return value.trim();
}

function optionalStr(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new Error(`Invalid backup: "${key}" must be a string.`);
  return value.trim() || null;
}

function integer(record: Record<string, unknown>, key: string, max: number, fallback?: number): number {
  const value = record[key];
  if ((value === undefined || value === null) && fallback !== undefined) return fallback;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new Error(`Invalid backup: "${key}" must be a whole number between 0 and ${max}.`);
  }
  return value;
}

function date(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new Error(`Invalid backup: "${key}" must be a valid date string.`);
  }
  return new Date(value).toISOString();
}

function rows<T>(value: unknown, key: string, parse: (row: Record<string, unknown>) => T): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`Invalid backup: "${key}" must be an array.`);
  return value.map((row) => {
    if (!isRecord(row)) throw new Error(`Invalid backup: every "${key}" entry must be an object.`);
    return parse(row);
  });
}

/**
 * Version 1/2 files hold rupee numbers. Floating-point noise below 0.001 of the smallest unit is
 * accepted; real extra precision is refused rather than silently rounded.
 */
function legacyScaled(value: unknown, scale: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid backup: "${label}" must be a non-negative number.`);
  }
  const scaledValue = value * scale;
  const rounded = Math.round(scaledValue);
  if (Math.abs(scaledValue - rounded) >= 0.001 || rounded > max) {
    throw new Error(`Invalid backup: "${label}" has more precision than SiteLedger stores or is too large.`);
  }
  return rounded;
}
const legacyAmount = (value: unknown, label: string) => legacyScaled(value, 100, MAX_AMOUNT_PAISE, label);
const legacyRate = (value: unknown, label: string) => legacyScaled(value, 100, MAX_RATE_PAISE, label);
const legacyQuantity = (value: unknown, label: string) => legacyScaled(value, 1000, MAX_QUANTITY_MILLI, label);
const legacyOptional = (record: Record<string, unknown>, key: string, convert: (v: unknown, l: string) => number) =>
  record[key] === undefined || record[key] === null ? 0 : convert(record[key], key);

// Version 1/2 files predate the catalog's explicit delivery mode, so the old name rule is applied once, here.
const legacyDeliveryMode = (name: string): DeliveryMode => (/^(sand|stone)$/i.test(name.trim()) ? 'per_unit' : 'flat');

function parseVersion3(value: Record<string, unknown>): PortableBackup {
  if (value['currency'] !== 'INR' || value['moneyUnit'] !== 'paise' || value['quantityScale'] !== 1000) {
    throw new Error('Unsupported backup: amounts must be INR paise with quantities in thousandths.');
  }
  const project = value['project'];
  if (!isRecord(project)) throw new Error('Invalid backup: project data is missing.');
  const backup: PortableBackup = {
    formatVersion: 3,
    currency: 'INR',
    moneyUnit: 'paise',
    quantityScale: 1000,
    exportedAt: typeof value['exportedAt'] === 'string' ? value['exportedAt'] : '',
    project: {
      name: str(project, 'name'),
      contractorKey: str(project, 'contractorKey'),
      serviceType: str(project, 'serviceType'),
      serviceProviderCategory: str(project, 'serviceProviderCategory'),
      serviceRatePaise: integer(project, 'serviceRatePaise', MAX_RATE_PAISE),
      serviceQtyMilli: integer(project, 'serviceQtyMilli', MAX_QUANTITY_MILLI),
      totalServiceChargePaise: integer(project, 'totalServiceChargePaise', MAX_AMOUNT_PAISE),
    },
    retailers: rows(value['retailers'], 'retailers', (r) => ({
      key: str(r, 'key'), name: str(r, 'name'), category: optionalStr(r, 'category') ?? GENERAL_CATEGORY,
      phone: optionalStr(r, 'phone'), defaultDeliveryPaise: integer(r, 'defaultDeliveryPaise', MAX_RATE_PAISE, 0),
    })),
    contractors: rows(value['contractors'], 'contractors', (r) => ({
      key: str(r, 'key'), name: str(r, 'name'), category: optionalStr(r, 'category') ?? GENERAL_CATEGORY,
      phone: optionalStr(r, 'phone'), defaultRatePaise: integer(r, 'defaultRatePaise', MAX_RATE_PAISE, 0),
    })),
    providers: rows(value['providers'], 'providers', (r) => ({ key: str(r, 'key'), name: str(r, 'name') })),
    otherReceivers: rows(value['otherReceivers'], 'otherReceivers', (r) => ({ key: str(r, 'key'), name: str(r, 'name') })),
    materials: rows(value['materials'], 'materials', (r) => ({
      key: str(r, 'key'), name: str(r, 'name'), defaultPricePaise: integer(r, 'defaultPricePaise', MAX_RATE_PAISE, 0),
      deliveryMode: r['deliveryMode'] === 'per_unit' ? 'per_unit' : 'flat',
    })),
    estimations: rows(value['estimations'], 'estimations', (r) => ({
      materialKey: str(r, 'materialKey'), unit: str(r, 'unit'),
      quantityMilli: integer(r, 'quantityMilli', MAX_QUANTITY_MILLI),
      unitPricePaise: integer(r, 'unitPricePaise', MAX_RATE_PAISE, 0),
      totalCostPaise: integer(r, 'totalCostPaise', MAX_AMOUNT_PAISE, 0),
    })),
    purchases: rows(value['purchases'], 'purchases', (r) => ({
      materialKey: str(r, 'materialKey'), retailerKey: str(r, 'retailerKey'),
      quantityMilli: integer(r, 'quantityMilli', MAX_QUANTITY_MILLI),
      unitPricePaise: integer(r, 'unitPricePaise', MAX_RATE_PAISE),
      deliveryChargePaise: integer(r, 'deliveryChargePaise', MAX_RATE_PAISE, 0),
      totalPricePaise: integer(r, 'totalPricePaise', MAX_AMOUNT_PAISE),
      deliveryDate: date(r, 'deliveryDate'),
    })),
    transactions: rows(value['transactions'], 'transactions', (r) => ({
      providerKey: str(r, 'providerKey'), receiverKey: str(r, 'receiverKey'),
      amountPaise: integer(r, 'amountPaise', MAX_AMOUNT_PAISE), dateTime: date(r, 'dateTime'),
    })),
  };
  assertReferences(backup);
  return backup;
}

/** Converts a version 1/2 file (names and rupee amounts) into the portable form. */
function parseLegacy(value: Record<string, unknown>): PortableBackup {
  const project = value['project'] ?? value['work'];
  if (!isRecord(project)) throw new Error('Invalid backup: project data is missing.');
  const contractorName = str(project, 'contractorName');
  const category = optionalStr(project, 'serviceProviderCategory') ?? GENERAL_CATEGORY;

  const retailers = new Map<string, BackupRetailer>();
  const materials = new Map<string, BackupMaterial>();
  const providers = new Map<string, BackupParty>();
  const others = new Map<string, BackupParty>();
  const materialFor = (name: string, price: number): string => {
    const key = `m:${name.toLowerCase()}`;
    if (!materials.has(key)) {
      materials.set(key, { key, name, defaultPricePaise: price, deliveryMode: legacyDeliveryMode(name) });
    }
    return key;
  };

  const purchases = rows(value['materials'], 'materials', (r) => {
    const name = str(r, 'name');
    const retailerName = str(r, r['retailerName'] === undefined ? 'builderName' : 'retailerName');
    const retailerKey = `r:${retailerName.toLowerCase()}`;
    if (!retailers.has(retailerKey)) {
      retailers.set(retailerKey, { key: retailerKey, name: retailerName, category: GENERAL_CATEGORY, phone: null, defaultDeliveryPaise: 0 });
    }
    const unitPricePaise = legacyRate(r['unitPrice'], 'unitPrice');
    return {
      materialKey: materialFor(name, unitPricePaise), retailerKey,
      quantityMilli: legacyQuantity(r['qty'], 'qty'), unitPricePaise,
      deliveryChargePaise: legacyOptional(r, 'deliveryCharge', legacyRate),
      totalPricePaise: legacyAmount(r['totalPrice'], 'totalPrice'), deliveryDate: date(r, 'deliveryDate'),
    };
  });
  const estimations = rows(value['estimations'], 'estimations', (r) => {
    const unitPricePaise = legacyOptional(r, 'unitPrice', legacyRate);
    return {
      materialKey: materialFor(str(r, 'materialName'), unitPricePaise), unit: str(r, 'unit'),
      quantityMilli: legacyQuantity(r['qty'], 'qty'), unitPricePaise,
      totalCostPaise: legacyOptional(r, 'totalCost', legacyAmount),
    };
  });

  const contractorKey = `c:${contractorName.toLowerCase()}`;
  const transactions = rows(value['transactions'], 'transactions', (r) => {
    const providerName = str(r, 'provider');
    const receiverName = str(r, 'receiver');
    const providerKey = `p:${providerName.toLowerCase()}`;
    if (!providers.has(providerKey)) providers.set(providerKey, { key: providerKey, name: providerName });
    let receiverKey = `r:${receiverName.toLowerCase()}`;
    if (!retailers.has(receiverKey)) {
      if (receiverName.toLowerCase() === contractorName.toLowerCase()) {
        receiverKey = contractorKey;
      } else {
        receiverKey = `o:${receiverName.toLowerCase()}`;
        if (!others.has(receiverKey)) others.set(receiverKey, { key: receiverKey, name: receiverName });
      }
    }
    return { providerKey, receiverKey, amountPaise: legacyAmount(r['amount'], 'amount'), dateTime: date(r, 'dateTime') };
  });

  const backup: PortableBackup = {
    formatVersion: 3,
    currency: 'INR',
    moneyUnit: 'paise',
    quantityScale: 1000,
    exportedAt: '',
    project: {
      name: str(project, 'name'), contractorKey, serviceType: str(project, 'serviceType'),
      serviceProviderCategory: category,
      serviceRatePaise: legacyRate(project['serviceRate'], 'serviceRate'),
      serviceQtyMilli: legacyQuantity(project['serviceQty'], 'serviceQty'),
      totalServiceChargePaise: legacyAmount(project['totalServiceCharge'], 'totalServiceCharge'),
    },
    retailers: [...retailers.values()],
    contractors: [{ key: contractorKey, name: contractorName, category, phone: null, defaultRatePaise: 0 }],
    providers: [...providers.values()],
    otherReceivers: [...others.values()],
    materials: [...materials.values()],
    estimations,
    purchases,
    transactions,
  };
  assertReferences(backup);
  return backup;
}

function assertReferences(backup: PortableBackup): void {
  const keys = new Set<string>();
  for (const list of [backup.retailers, backup.contractors, backup.providers, backup.otherReceivers, backup.materials]) {
    for (const item of list) {
      if (keys.has(item.key)) throw new Error(`Invalid backup: duplicate key "${item.key}".`);
      keys.add(item.key);
    }
  }
  const has = (list: { key: string }[], key: string, what: string) => {
    if (!list.some((item) => item.key === key)) throw new Error(`Invalid backup: unknown ${what} "${key}".`);
  };
  has(backup.contractors, backup.project.contractorKey, 'contractor');
  for (const e of backup.estimations) has(backup.materials, e.materialKey, 'material');
  for (const p of backup.purchases) {
    has(backup.materials, p.materialKey, 'material');
    has(backup.retailers, p.retailerKey, 'retailer');
  }
  for (const t of backup.transactions) {
    has(backup.providers, t.providerKey, 'provider');
    if (![backup.retailers, backup.contractors, backup.providers, backup.otherReceivers].some((list) => list.some((i) => i.key === t.receiverKey))) {
      throw new Error(`Invalid backup: unknown receiver "${t.receiverKey}".`);
    }
  }
}

function parseBackup(value: unknown): PortableBackup {
  if (!isRecord(value)) throw new Error('Invalid backup file: expected a JSON object.');
  const version = value['formatVersion'];
  if (version === 3) return parseVersion3(value);
  if (version === undefined || version === 1 || version === 2) return parseLegacy(value);
  throw new Error('Unsupported project backup version.');
}

const now = () => new Date().toISOString();

@Injectable({ providedIn: 'root' })
export class BackupService {
  constructor(
    private coreDb: CoreDbService,
    private projectService: ProjectService,
  ) {}

  // ---- export ---------------------------------------------------------------------------------

  async gatherProjectBackup(projectId: number): Promise<PortableBackup> {
    const [projectRows, estimationRows, purchaseRows, transactionRows] = await Promise.all([
      this.coreDb.query(
        `SELECT p.name, p.contractor_id AS contractorId, st.name AS serviceType, sc.name AS category,
                p.service_rate_paise AS rate, p.service_qty_milli AS qty, p.total_service_charge_paise AS total
         FROM projects p JOIN service_types st ON st.id = p.service_type_id
         JOIN service_provider_categories sc ON sc.id = p.service_provider_category_id WHERE p.id = ?`,
        [projectId],
      ),
      this.coreDb.query(
        `SELECT e.material_id AS materialId, u.name AS unit, e.quantity_milli AS qty,
                e.unit_price_paise AS price, e.total_cost_paise AS total
         FROM project_estimations e JOIN units u ON u.id = e.unit_id WHERE e.project_id = ? ORDER BY e.id`,
        [projectId],
      ),
      this.coreDb.query(
        `SELECT material_id AS materialId, retailer_id AS retailerId, quantity_milli AS qty, unit_price_paise AS price,
                delivery_charge_paise AS delivery, total_price_paise AS total, delivery_date AS date
         FROM material_purchases WHERE project_id = ? ORDER BY id`,
        [projectId],
      ),
      this.coreDb.query(
        `SELECT provider_party_id AS providerId, receiver_party_id AS receiverId, amount_paise AS amount, date_time AS date
         FROM transactions WHERE project_id = ? ORDER BY id`,
        [projectId],
      ),
    ]);
    const project: any = projectRows[0];
    if (!project) throw new Error(`Cannot export project ${projectId}: it was not found.`);

    const retailerIds = [...new Set(purchaseRows.map((r: any) => Number(r.retailerId)))];
    const materialIds = [...new Set([...estimationRows, ...purchaseRows].map((r: any) => Number(r.materialId)))];
    const partyIds = [...new Set(transactionRows.flatMap((r: any) => [Number(r.providerId), Number(r.receiverId)]))];
    const marks = (ids: number[]) => (ids.length ? ids.map(() => '?').join(',') : 'NULL');

    const [retailers, contractors, materials, parties] = await Promise.all([
      this.coreDb.query(
        `SELECT r.id, p.display_name AS name, c.name AS category, r.phone, r.default_delivery_paise AS rate, r.party_id AS partyId
         FROM retailers r JOIN parties p ON p.id = r.party_id JOIN retailer_categories c ON c.id = r.category_id
         WHERE r.id IN (${marks(retailerIds)}) OR r.party_id IN (${marks(partyIds)})`,
        [...retailerIds, ...partyIds],
      ),
      this.coreDb.query(
        `SELECT k.id, p.display_name AS name, c.name AS category, k.phone, k.default_rate_paise AS rate, k.party_id AS partyId
         FROM contractors k JOIN parties p ON p.id = k.party_id JOIN service_provider_categories c ON c.id = k.category_id
         WHERE k.id = ? OR k.party_id IN (${marks(partyIds)})`,
        [Number(project.contractorId), ...partyIds],
      ),
      this.coreDb.query(
        `SELECT id, name, default_price_paise AS price, delivery_mode AS mode FROM material_catalog
         WHERE id IN (${marks(materialIds)})`,
        materialIds,
      ),
      this.coreDb.query(`SELECT id, display_name AS name FROM parties WHERE id IN (${marks(partyIds)})`, partyIds),
    ]);

    const retailerKey = (id: number) => `retailer-${id}`;
    const contractorKey = (id: number) => `contractor-${id}`;
    const materialKey = (id: number) => `material-${id}`;
    const providerKey = (id: number) => `party-${id}`;
    const retailerByParty = new Map<number, any>(retailers.map((r: any) => [Number(r.partyId), r]));
    const contractorByParty = new Map<number, any>(contractors.map((c: any) => [Number(c.partyId), c]));

    const providerIds = [...new Set(transactionRows.map((r: any) => Number(r.providerId)))];
    const receiverKeyOf = (partyId: number): string => {
      const retailer = retailerByParty.get(partyId);
      if (retailer) return retailerKey(Number(retailer.id));
      const contractor = contractorByParty.get(partyId);
      return contractor ? contractorKey(Number(contractor.id)) : providerKey(partyId);
    };
    const partyName = (id: number) => String((parties.find((p: any) => Number(p.id) === id) as any)?.name ?? '');

    const otherReceiverIds = [...new Set(transactionRows.map((r: any) => Number(r.receiverId)))]
      .filter((id) => !retailerByParty.has(id) && !contractorByParty.has(id) && !providerIds.includes(id));

    return {
      formatVersion: 3,
      currency: 'INR',
      moneyUnit: 'paise',
      quantityScale: 1000,
      exportedAt: now(),
      project: {
        name: String(project.name),
        contractorKey: contractorKey(Number(project.contractorId)),
        serviceType: String(project.serviceType),
        serviceProviderCategory: String(project.category),
        serviceRatePaise: Number(project.rate),
        serviceQtyMilli: Number(project.qty),
        totalServiceChargePaise: Number(project.total),
      },
      retailers: retailers.map((r: any) => ({
        key: retailerKey(Number(r.id)), name: String(r.name), category: String(r.category),
        phone: r.phone === null ? null : String(r.phone), defaultDeliveryPaise: Number(r.rate),
      })),
      contractors: contractors.map((c: any) => ({
        key: contractorKey(Number(c.id)), name: String(c.name), category: String(c.category),
        phone: c.phone === null ? null : String(c.phone), defaultRatePaise: Number(c.rate),
      })),
      providers: providerIds.map((id) => ({ key: providerKey(id), name: partyName(id) })),
      otherReceivers: otherReceiverIds.map((id) => ({ key: providerKey(id), name: partyName(id) })),
      materials: materials.map((m: any) => ({
        key: materialKey(Number(m.id)), name: String(m.name), defaultPricePaise: Number(m.price),
        deliveryMode: m.mode === 'per_unit' ? 'per_unit' : 'flat',
      })),
      estimations: estimationRows.map((e: any) => ({
        materialKey: materialKey(Number(e.materialId)), unit: String(e.unit), quantityMilli: Number(e.qty),
        unitPricePaise: Number(e.price), totalCostPaise: Number(e.total),
      })),
      purchases: purchaseRows.map((p: any) => ({
        materialKey: materialKey(Number(p.materialId)), retailerKey: retailerKey(Number(p.retailerId)),
        quantityMilli: Number(p.qty), unitPricePaise: Number(p.price), deliveryChargePaise: Number(p.delivery),
        totalPricePaise: Number(p.total), deliveryDate: String(p.date),
      })),
      transactions: transactionRows.map((t: any) => ({
        providerKey: providerKey(Number(t.providerId)), receiverKey: receiverKeyOf(Number(t.receiverId)),
        amountPaise: Number(t.amount), dateTime: String(t.date),
      })),
    };
  }

  async exportProjectToFile(projectId: number): Promise<void> {
    const backupData = await this.gatherProjectBackup(projectId);
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      const safeName = backupData.project.name.replace(/[^a-z0-9]/gi, '_').toLowerCase();
      anchor.download = `siteledger_backup_${safeName}.json`;
      anchor.click();
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // ---- import ---------------------------------------------------------------------------------

  /** Reads and validates a file and lists every item that already exists here, without writing anything. */
  async planImport(file: File): Promise<ImportPlan> {
    const raw = await new Promise<unknown>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') {
          reject(new Error('Could not read the backup file as text.'));
          return;
        }
        try {
          resolve(JSON.parse(reader.result));
        } catch (error) {
          reject(new Error('Backup file is not valid JSON.', { cause: error }));
        }
      };
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read backup file.'));
      reader.readAsText(file);
    });
    const backup = parseBackup(raw);
    return { backup, conflicts: await this.findConflicts(backup) };
  }

  private async findConflicts(backup: PortableBackup): Promise<ImportConflict[]> {
    const conflicts: ImportConflict[] = [];
    const lookup = async (kind: ImportEntityKind, key: string, name: string, sql: string, linkOnly = false) => {
      const matches = (await this.coreDb.query(sql, [name])).map((row: any) => ({ id: Number(row.id), name: String(row.name) }));
      if (matches.length > 0) {
        conflicts.push({ key, kind, name, matches, resolution: linkOnly ? matches[0].id : null, linkOnly });
      }
    };
    for (const r of backup.retailers) {
      await lookup('retailer', r.key, r.name,
        `SELECT r.id AS id, p.display_name AS name FROM retailers r JOIN parties p ON p.id = r.party_id
         WHERE r.archived_at IS NULL AND p.display_name = ? COLLATE NOCASE ORDER BY r.id`);
    }
    for (const c of backup.contractors) {
      await lookup('contractor', c.key, c.name,
        `SELECT k.id AS id, p.display_name AS name FROM contractors k JOIN parties p ON p.id = k.party_id
         WHERE k.archived_at IS NULL AND p.display_name = ? COLLATE NOCASE ORDER BY k.id`);
    }
    for (const p of backup.providers) {
      await lookup('provider', p.key, p.name,
        `SELECT id, display_name AS name FROM parties WHERE archived_at IS NULL AND display_name = ? COLLATE NOCASE ORDER BY id`);
    }
    for (const p of backup.otherReceivers) {
      await lookup('receiver', p.key, p.name,
        `SELECT id, display_name AS name FROM parties WHERE archived_at IS NULL AND display_name = ? COLLATE NOCASE ORDER BY id`);
    }
    for (const m of backup.materials) {
      await lookup('material', m.key, m.name,
        `SELECT id, name FROM material_catalog WHERE archived_at IS NULL AND name = ? COLLATE NOCASE ORDER BY id`, true);
    }
    return conflicts;
  }

  /** Writes the whole project in one transaction. Every conflict must have been resolved. */
  async commitImport(plan: ImportPlan): Promise<string> {
    const unresolved = plan.conflicts.find((conflict) => conflict.resolution === null);
    if (unresolved) throw new Error(`Decide how to import "${unresolved.name}" before continuing.`);
    const backup = plan.backup;
    const resolution = new Map(plan.conflicts.map((conflict) => [conflict.key, conflict.resolution as 'create' | number]));

    await this.coreDb.transaction(async (tx) => {
      const insertParty = async (name: string): Promise<number> => {
        const result = await tx.execute({
          sql: `INSERT INTO parties (display_name, original_name, origin) VALUES (?, ?, 'user')`,
          args: [name, name],
        });
        return Number(result.lastInsertRowid);
      };
      const partyOfRole = async (table: 'retailers' | 'contractors', id: number): Promise<number> => {
        const row = await tx.execute({ sql: `SELECT party_id FROM ${table} WHERE id = ?`, args: [id] });
        if (row.rows.length === 0) throw new Error('A record chosen during import no longer exists.');
        return Number(row.rows[0]['party_id']);
      };

      const retailerIds = new Map<string, number>();
      const retailerParties = new Map<string, number>();
      for (const r of backup.retailers) {
        const choice = resolution.get(r.key);
        let id: number;
        let partyId: number;
        if (typeof choice === 'number') {
          id = choice;
          partyId = await partyOfRole('retailers', id);
        } else {
          partyId = await insertParty(r.name);
          const categoryId = await ensureLookup(tx, 'retailer_categories', r.category);
          const created = await tx.execute({
            sql: `INSERT INTO retailers (party_id, category_id, default_delivery_paise, phone) VALUES (?, ?, ?, ?)`,
            args: [partyId, categoryId, r.defaultDeliveryPaise, r.phone],
          });
          id = Number(created.lastInsertRowid);
        }
        retailerIds.set(r.key, id);
        retailerParties.set(r.key, partyId);
      }

      const contractorIds = new Map<string, number>();
      const contractorParties = new Map<string, number>();
      for (const c of backup.contractors) {
        const choice = resolution.get(c.key);
        let id: number;
        let partyId: number;
        if (typeof choice === 'number') {
          id = choice;
          partyId = await partyOfRole('contractors', id);
        } else {
          partyId = await insertParty(c.name);
          const categoryId = await ensureLookup(tx, 'service_provider_categories', c.category);
          const created = await tx.execute({
            sql: `INSERT INTO contractors (party_id, category_id, default_rate_paise, phone) VALUES (?, ?, ?, ?)`,
            args: [partyId, categoryId, c.defaultRatePaise, c.phone],
          });
          id = Number(created.lastInsertRowid);
        }
        contractorIds.set(c.key, id);
        contractorParties.set(c.key, partyId);
      }

      const plainParties = new Map<string, number>();
      for (const p of [...backup.providers, ...backup.otherReceivers]) {
        const choice = resolution.get(p.key);
        plainParties.set(p.key, typeof choice === 'number' ? choice : await insertParty(p.name));
      }

      const materialIds = new Map<string, number>();
      for (const m of backup.materials) {
        const choice = resolution.get(m.key);
        if (typeof choice === 'number') {
          materialIds.set(m.key, choice);
          continue;
        }
        const created = await tx.execute({
          sql: 'INSERT INTO material_catalog (name, default_price_paise, delivery_mode) VALUES (?, ?, ?)',
          args: [m.name, m.defaultPricePaise, m.deliveryMode],
        });
        materialIds.set(m.key, Number(created.lastInsertRowid));
      }

      const nameOfParty = async (partyId: number) =>
        String((await tx.execute({ sql: 'SELECT display_name FROM parties WHERE id = ?', args: [partyId] })).rows[0]['display_name']);
      const nameOfMaterial = async (id: number) =>
        String((await tx.execute({ sql: 'SELECT name FROM material_catalog WHERE id = ?', args: [id] })).rows[0]['name']);

      const p = backup.project;
      const contractorId = contractorIds.get(p.contractorKey) as number;
      const projectResult = await tx.execute({
        sql: `INSERT INTO projects (name, contractor_id, contractor_name_snapshot, service_type_id,
                service_provider_category_id, service_rate_paise, service_qty_milli, total_service_charge_paise)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          p.name, contractorId, await nameOfParty(contractorParties.get(p.contractorKey) as number),
          await ensureLookup(tx, 'service_types', p.serviceType),
          await ensureLookup(tx, 'service_provider_categories', p.serviceProviderCategory),
          p.serviceRatePaise, p.serviceQtyMilli, p.totalServiceChargePaise,
        ],
      });
      const projectId = Number(projectResult.lastInsertRowid);

      for (const e of backup.estimations) {
        await tx.execute({
          sql: `INSERT INTO project_estimations (project_id, material_id, unit_id, quantity_milli, unit_price_paise, total_cost_paise)
                VALUES (?, ?, ?, ?, ?, ?)`,
          args: [projectId, materialIds.get(e.materialKey) as number, await ensureLookup(tx, 'units', e.unit),
            e.quantityMilli, e.unitPricePaise, e.totalCostPaise],
        });
      }
      for (const m of backup.purchases) {
        const materialId = materialIds.get(m.materialKey) as number;
        await tx.execute({
          sql: `INSERT INTO material_purchases (material_id, retailer_id, project_id, material_name_snapshot, retailer_name_snapshot,
                  quantity_milli, unit_price_paise, delivery_charge_paise, total_price_paise, delivery_date)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [materialId, retailerIds.get(m.retailerKey) as number, projectId, await nameOfMaterial(materialId),
            await nameOfParty(retailerParties.get(m.retailerKey) as number),
            m.quantityMilli, m.unitPricePaise, m.deliveryChargePaise, m.totalPricePaise, m.deliveryDate],
        });
      }
      for (const t of backup.transactions) {
        const providerId = plainParties.get(t.providerKey) as number;
        const receiverId = (retailerParties.get(t.receiverKey) ?? contractorParties.get(t.receiverKey)
          ?? plainParties.get(t.receiverKey)) as number;
        await tx.execute({
          sql: `INSERT INTO transactions (provider_party_id, receiver_party_id, project_id, provider_name_snapshot,
                  receiver_name_snapshot, amount_paise, date_time) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          args: [providerId, receiverId, projectId, await nameOfParty(providerId), await nameOfParty(receiverId),
            t.amountPaise, t.dateTime],
        });
      }
    });

    this.projectService.projectsListChanged$.next();
    return backup.project.name;
  }

  /** Convenience for callers that have no conflicts to review, such as automated checks. */
  async importProjectFromFile(file: File): Promise<string> {
    const plan = await this.planImport(file);
    if (plan.conflicts.some((conflict) => conflict.resolution === null)) {
      throw new Error('The file contains items that already exist and need a decision.');
    }
    return this.commitImport(plan);
  }
}

