import { strict as assert } from 'node:assert';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createClient } from '@libsql/client';
import { build } from 'esbuild';

const result = await build({
  stdin: {
    contents: `
      export { CoreDbService } from './core-db.service';
      export { DirectoryService } from './directory.service';
      export { RetailerService } from './retailer.service';
      export { ServiceProviderService } from './service-provider.service';
      export { ProjectService } from './project.service';
      export { MaterialService } from './material.service';
      export { TransactionService } from './transaction.service';
      export { BackupService } from './backup.service';
      export { DirectoryManagerComponent } from '../components/directory-manager/directory-manager.component';
      export { RetailerDetailComponent } from '../components/directory-manager/retailer-detail.component';
      export { TransactionsComponent } from '../../feature/transactions/transactions.component';
    `,
    resolveDir: dirname(fileURLToPath(import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  tsconfig: 'tsconfig.app.json',
  plugins: [{
    name: 'isolated-database',
    setup(builder) {
      builder.onResolve({ filter: /^@angular\/core$/ }, () => ({ path: 'angular', namespace: 'stub' }));
      builder.onResolve({ filter: /^@angular\/common$/ }, () => ({ path: 'common', namespace: 'stub' }));
      builder.onResolve({ filter: /^@angular\/forms$/ }, () => ({ path: 'forms', namespace: 'stub' }));
      builder.onResolve({ filter: /^ng-zorro-antd\/drawer$/ }, () => ({ path: 'drawer', namespace: 'stub' }));
      builder.onResolve({ filter: /^ng-zorro-antd\/popconfirm$/ }, () => ({ path: 'popconfirm', namespace: 'stub' }));
      builder.onResolve({ filter: /^ng-zorro-antd\/spin$/ }, () => ({ path: 'spin', namespace: 'stub' }));
      builder.onResolve({ filter: /textfield\/textfield\.component$/ }, () => ({ path: 'textfield', namespace: 'stub' }));
      builder.onResolve({ filter: /transaction-(by-date|receiver|card|form)\.component$/ }, () => ({ path: 'transaction-components', namespace: 'stub' }));
      builder.onResolve({ filter: /tab-switcher\.component$/ }, () => ({ path: 'tabs', namespace: 'stub' }));
      builder.onResolve({ filter: /page-header\/page-header\.component$/ }, () => ({ path: 'header', namespace: 'stub' }));
      builder.onResolve({ filter: /^@libsql\/client\/web$/ }, () => ({ path: 'client', namespace: 'stub' }));
      builder.onResolve({ filter: /environments\/environment$/ }, () => ({ path: 'environment', namespace: 'stub' }));
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({
        contents: {
          angular: `export const Injectable = () => (target) => target;
            export const Component = Injectable;
            export const Input = Injectable, Output = Injectable, ViewChild = Injectable;
            export class EventEmitter { emit() {} }`,
          common: 'export class DecimalPipe {} export class DatePipe {} export class NgTemplateOutlet {} export class CommonModule {}',
          forms: 'export class FormsModule {} export class FormBuilder {} export const Validators = {};',
          drawer: 'export class NzDrawerModule {}',
          popconfirm: 'export class NzPopconfirmModule {}',
          spin: 'export class NzSpinModule {}',
          textfield: 'export class TextfieldComponent {}',
          'transaction-components': `export class TransactionByDateComponent {}
            export class TransactionReceiverComponent {} export class TransactionCardComponent {}
            export class TransactionFormComponent {}`,
          tabs: 'export class TabSwitcherComponent {}',
          header: 'export class PageHeaderComponent {}',
          client: 'export const createClient = () => globalThis.__retailerTestDb;',
          environment: 'export const environment = {};',
        }[path],
      }));
    },
  }],
});
const services = await import(
  `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`
);

async function setup(db) {
  globalThis.__retailerTestDb = db;
  const core = new services.CoreDbService();
  await core.readyPromise;
  const projects = new services.ProjectService(core);
  const materials = new services.MaterialService(core, projects);
  const transactions = new services.TransactionService(core, projects);
  const directory = new services.DirectoryService(core);
  return {
    core,
    projects,
    materials,
    transactions,
    directory,
    retailers: new services.RetailerService(core, directory),
    providers: new services.ServiceProviderService(core, directory),
    backups: new services.BackupService(projects, materials, transactions),
  };
}

test('startup migrates legacy purchases and directory edits retain payment links', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.executeMultiple(`
      CREATE TABLE builders (name TEXT PRIMARY KEY, deliveryCharge REAL NOT NULL DEFAULT 0);
      CREATE TABLE materials (id INTEGER PRIMARY KEY, name TEXT, qty REAL, unitPrice REAL, totalPrice REAL,
        deliveryDate TEXT, builderName TEXT, deliveryCharge REAL, projectId INTEGER);
      CREATE TABLE transactions (id INTEGER PRIMARY KEY, amount REAL, dateTime TEXT, provider TEXT, receiver TEXT, projectId INTEGER);
      INSERT INTO builders VALUES ('Shop', 150);
      INSERT INTO materials VALUES (1, 'Sand', 2, 100, 500, '2026-01-01', 'Shop', 150, NULL);
      INSERT INTO transactions VALUES (1, 200, '2026-01-01', 'Bank', 'Shop', NULL);
    `);
    const { retailers, providers, materials, transactions } = await setup(db);
    assert.equal((await retailers.getEntries()).find((entry) => entry.name === 'Shop').defaultRate, 150);
    assert.equal((await materials.getFilteredMaterials({ retailers: ['Shop'] }))[0].retailerName, 'Shop');

    await retailers.saveEntry({ name: 'Shop New', defaultRate: 150, phone: '+91 123-456' }, 'Shop');
    assert.equal((await retailers.getEntries()).find((entry) => entry.name === 'Shop New').phone, '+91 123-456');
    assert.equal((await materials.getFilteredMaterials({ retailers: ['Shop New'] }))[0].totalPrice, 500);
    assert.equal((await transactions.getFilteredTransactions({ receivers: ['Shop New'] }))[0].amount, 200);
    await retailers.saveEntry({ name: 'Shop New', defaultRate: 150, phone: '' }, 'Shop New');
    assert.equal((await retailers.getEntries()).find((entry) => entry.name === 'Shop New').phone, null);

    await providers.saveEntry({ name: 'Electrician', category: 'Electrician', defaultRate: 20, phone: '0123 456' });
    assert.equal((await providers.getEntries()).find((entry) => entry.name === 'Electrician').phone, '0123 456');
    await providers.saveEntry({ name: 'Electrician', category: 'Electrician', defaultRate: 20, phone: '' }, 'Electrician');
    assert.equal((await providers.getEntries()).find((entry) => entry.name === 'Electrician').phone, null);
  } finally {
    delete globalThis.__retailerTestDb;
    db.close();
  }
});

test('startup seeds retailers from legacy purchases when no directory exists', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.executeMultiple(`
      CREATE TABLE materials (id INTEGER PRIMARY KEY, name TEXT, qty REAL, unitPrice REAL, totalPrice REAL,
        deliveryDate TEXT, builderName TEXT, deliveryCharge REAL, projectId INTEGER);
      INSERT INTO materials VALUES (1, 'Sand', 1, 100, 100, '2026-01-01', 'Old Shop', 0, NULL);
    `);
    const { retailers, materials } = await setup(db);
    assert.ok((await retailers.getEntries()).some((entry) => entry.name === 'Old Shop'));
    assert.equal((await materials.getFilteredMaterials({ retailers: ['Old Shop'] })).length, 1);
  } finally {
    delete globalThis.__retailerTestDb;
    db.close();
  }
});

test('directory editor loads, saves and resets phone numbers for both directory kinds', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    const { directory, retailers, providers } = await setup(db);
    for (const kind of ['retailers', 'contractors']) {
      const editor = new services.DirectoryManagerComponent(directory, { markForCheck() {} });
      editor.kind = kind;
      editor.newName = `Contact ${kind}`;
      editor.newPhone = '+91 111 222';
      await editor.save();
      assert.equal(editor.newPhone, '');
      const entry = editor.entries.find((item) => item.name === `Contact ${kind}`);
      assert.equal(entry.phone, '+91 111 222');
      editor.editEntry(entry);
      assert.equal(editor.newPhone, '+91 111 222');
      editor.newPhone = '';
      await editor.save();
      const entries = await (kind === 'retailers' ? retailers : providers).getEntries();
      assert.equal(entries.find((item) => item.name === entry.name).phone, null);
      editor.editEntry(editor.entries.find((item) => item.name === entry.name));
      editor.cancelEdit();
      assert.equal(editor.newPhone, '');
    }
  } finally {
    delete globalThis.__retailerTestDb;
    db.close();
  }
});

test('retailer page loads on initialization and ignores loads after destruction', async () => {
  let resolveEntries;
  const directory = {
    getEntries: (kind) => {
      assert.equal(kind, 'retailers');
      return new Promise((resolve) => { resolveEntries = resolve; });
    },
  };
  const editor = new services.DirectoryManagerComponent(directory, { markForCheck() {} });
  editor.kind = 'retailers';
  editor.page = true;
  editor.visible = true;
  editor.ngOnChanges({ kind: {}, visible: {} });
  assert.equal(editor.isLoading, true);
  editor.ngOnDestroy();
  resolveEntries([{ name: 'Shop', defaultRate: 0 }]);
  await Promise.resolve();
  assert.deepEqual(editor.entries, []);
});

test('payment receiver options group retailers separately from service providers', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    const { directory, retailers, providers, projects, transactions } = await setup(db);
    await retailers.saveEntry({ name: 'Shop', defaultRate: 0 });
    await providers.saveEntry({ name: 'Electrician', defaultRate: 0 });
    const component = new services.TransactionsComponent(
      {}, projects, transactions, directory, { markForCheck() {} }, retailers, providers,
    );
    await component.loadReceiverOptions();
    assert.ok(component.directoryReceivers.some((item) => item.name === 'Shop' && item.group === 'Retailers'));
    assert.ok(component.directoryReceivers.some((item) => item.name === 'Electrician' && item.group === 'Contractors'));
  } finally {
    delete globalThis.__retailerTestDb;
    db.close();
  }
});

test('provider history counts only linked payments and warns about shared retailer names', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    const { core, retailers, providers, projects, transactions } = await setup(db);
    await providers.saveEntry({ name: 'Alex', category: 'Electrician', defaultRate: 10 });
    await retailers.saveEntry({ name: 'Alex', defaultRate: 0 });
    const first = await projects.addProject({
      name: 'Wiring', contractorName: 'Alex', serviceType: 'Sq Ft',
      serviceRate: 10, serviceQty: 10, totalServiceCharge: 100,
    });
    const second = await projects.addProject({
      name: 'Lighting', contractorName: 'Alex', serviceType: 'Lump Sum',
      serviceRate: 50, serviceQty: 1, totalServiceCharge: 50,
    });
    const other = await projects.addProject({
      name: 'Other', contractorName: 'Someone else', serviceType: 'Lump Sum',
      serviceRate: 1000, serviceQty: 1, totalServiceCharge: 1000,
    });
    for (const [projectId, amount] of [[first, 30], [second, 20], [null, 10], [other, 40]]) {
      await transactions.addTransaction({
        projectId, amount, dateTime: '2026-01-01', provider: 'Bank', receiver: 'Alex',
      });
    }
    await core.run(
      'INSERT INTO contractor_bills (contractorName, projectDesc, totalAmount) VALUES (?, ?, ?)',
      ['Alex', 'Old bill', 300],
    );
    projects.activeProjectId$.next(other);
    const history = await providers.getProviderHistory('Alex');
    assert.equal(history.projects.length, 2);
    assert.equal(history.projectCharges, 150);
    assert.equal(history.linkedPayments, 50);
    assert.equal(history.unassignedPayments, 10);
    assert.equal(history.balance, 100);
    assert.equal(history.sharedRetailerName, true);
    assert.equal(history.bills[0].totalAmount, 300);
    assert.deepEqual(history.payments.map((payment) => payment.scope).sort(), ['linked', 'linked', 'other', 'unassigned']);
    assert.equal((await providers.getProviderHistory('Unknown')).balance, 0);

    await retailers.deleteEntry('Alex');
    await core.run('INSERT INTO materials (retailerName) VALUES (?)', ['Alex']);
    assert.equal((await providers.getProviderHistory('Alex')).sharedRetailerName, true);

    await transactions.addTransaction({
      projectId: first, amount: 200, dateTime: '2026-01-02', provider: 'Bank', receiver: 'Alex',
    });
    assert.equal((await providers.getProviderHistory('Alex')).balance, -100);
  } finally {
    delete globalThis.__retailerTestDb;
    db.close();
  }
});

test('closing provider details ignores a pending request', async () => {
  let resolveHistory;
  const directory = { getProviderHistory: () => new Promise((resolve) => { resolveHistory = resolve; }) };
  const editor = new services.DirectoryManagerComponent(directory, { markForCheck() {} });
  const pending = editor.openProvider({ name: 'Alex', defaultRate: 0 });
  editor.closeProvider();
  resolveHistory({ projects: [] });
  await pending;
  assert.equal(editor.selectedProvider, null);
  assert.equal(editor.providerHistory, null);
  assert.equal(editor.isLoadingProvider, false);
});

test('provider details surface load errors and can be retried', async () => {
  let shouldFail = true;
  const directory = {
    getProviderHistory: async () => {
      if (shouldFail) throw new Error('Database unavailable');
      return { projects: [] };
    },
  };
  const editor = new services.DirectoryManagerComponent(directory, { markForCheck() {} });
  const entry = { name: 'Alex', defaultRate: 0 };
  const originalError = console.error;
  try {
    console.error = () => {};
    await editor.openProvider(entry);
    assert.match(editor.providerError, /Could not load/);
    assert.equal(editor.providerHistory, null);
    shouldFail = false;
    await editor.openProvider(entry);
    assert.equal(editor.providerError, '');
    assert.deepEqual(editor.providerHistory.projects, []);
  } finally {
    console.error = originalError;
  }
});

test('retailer history totals project-linked purchases and payments without duplication', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    const { core, retailers, providers, projects, materials, transactions } = await setup(db);
    await retailers.saveEntry({ name: 'Shop', defaultRate: 10 });
    await providers.saveEntry({ name: 'Shop', defaultRate: 0 });
    const first = await projects.addProject({
      name: 'First', contractorName: 'Worker', serviceType: 'Lump Sum',
      serviceRate: 1, serviceQty: 1, totalServiceCharge: 1,
    });
    const second = await projects.addProject({
      name: 'Second', contractorName: 'Worker', serviceType: 'Lump Sum',
      serviceRate: 1, serviceQty: 1, totalServiceCharge: 1,
    });
    const other = await projects.addProject({
      name: 'Other', contractorName: 'Worker', serviceType: 'Lump Sum',
      serviceRate: 1, serviceQty: 1, totalServiceCharge: 1,
    });
    for (const [projectId, totalPrice] of [[first, 100], [first, 30], [second, 50], [null, 40], [999, 70]]) {
      await materials.addMaterial({
        projectId, name: 'Sand', qty: 1, unitPrice: totalPrice, totalPrice,
        deliveryDate: '2026-01-01', retailerName: 'Shop', deliveryCharge: 0,
      });
    }
    for (const [projectId, amount] of [[first, 25], [second, 15], [null, 20], [other, 100], [999, 60]]) {
      await transactions.addTransaction({
        projectId, amount, dateTime: '2026-01-01', provider: 'Bank', receiver: 'Shop',
      });
    }
    projects.activeProjectId$.next(other);
    const history = await retailers.getRetailerHistory('Shop');
    assert.equal(history.purchases.length, 5);
    assert.equal(history.projectPurchases, 180);
    assert.equal(history.unassignedPurchases, 40);
    assert.equal(history.linkedPayments, 40);
    assert.equal(history.unassignedPayments, 20);
    assert.equal(history.balance, 140);
    assert.equal(history.sharedProviderName, true);
    assert.deepEqual(history.payments.map((payment) => payment.scope).sort(), ['linked', 'linked', 'other', 'other', 'unassigned']);
    assert.equal((await retailers.getRetailerHistory('Unknown')).balance, 0);

    await providers.deleteEntry('Shop');
    await core.run('INSERT INTO contractor_bills (contractorName) VALUES (?)', ['Shop']);
    assert.equal((await retailers.getRetailerHistory('Shop')).sharedProviderName, true);
    await transactions.addTransaction({
      projectId: first, amount: 200, dateTime: '2026-01-02', provider: 'Bank', receiver: 'Shop',
    });
    assert.equal((await retailers.getRetailerHistory('Shop')).balance, -60);
  } finally {
    delete globalThis.__retailerTestDb;
    db.close();
  }
});

test('retailer detail handles load failures, retries, and destruction during loading', async () => {
  let shouldFail = true;
  const directory = {
    getRetailerHistory: async () => {
      if (shouldFail) throw new Error('Database unavailable');
      return { purchases: [], payments: [] };
    },
  };
  const component = new services.RetailerDetailComponent(directory, { markForCheck() {} });
  component.retailer = { name: 'Shop', defaultRate: 0 };
  const originalError = console.error;
  try {
    console.error = () => {};
    await component.loadHistory();
    assert.match(component.error, /Could not load/);
    assert.equal(component.history, null);
    shouldFail = false;
    await component.loadHistory();
    assert.equal(component.error, '');
    assert.deepEqual(component.history.purchases, []);

    let resolveHistory;
    directory.getRetailerHistory = () => new Promise((resolve) => { resolveHistory = resolve; });
    const pending = component.loadHistory();
    component.ngOnDestroy();
    resolveHistory({ purchases: ['stale'] });
    await pending;
    assert.equal(component.history, null);
  } finally {
    console.error = originalError;
  }
});

test('fresh startup and project backups support both legacy and current retailer fields', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    const { projects, materials, backups } = await setup(db);
    const id = await projects.addProject({
      name: 'Work', contractorName: 'Worker', serviceType: 'Sq Ft',
      serviceRate: 10, serviceQty: 1, totalServiceCharge: 10,
    });
    await materials.addMaterial({
      projectId: id, name: 'Sand', qty: 1, unitPrice: 100, totalPrice: 150,
      deliveryDate: '2026-01-01', retailerName: 'Shop', deliveryCharge: 50,
    });
    const backup = await backups.gatherProjectBackup(id);
    assert.equal(backup.formatVersion, 2);
    assert.equal(backup.materials[0].retailerName, 'Shop');
    assert.equal(backups.parseBackup(backup).materials[0].retailerName, 'Shop');

    const { retailerName, ...legacyMaterial } = backup.materials[0];
    const legacy = { ...backup, formatVersion: 1, materials: [{ ...legacyMaterial, builderName: retailerName }] };
    const parsed = backups.parseBackup(legacy);
    assert.equal(parsed.materials[0].retailerName, 'Shop');
    await backups.restoreProjectBackup(parsed);
    const projectsAfter = await projects.getProjects();
    assert.equal(projectsAfter.length, 2);
    assert.equal((await materials.getMaterialsForProject(projectsAfter[0].id))[0].retailerName, 'Shop');
  } finally {
    delete globalThis.__retailerTestDb;
    db.close();
  }
});
