import { describe, expect, it } from 'vitest';
import { DrizzleCheckoutUnitOfWork } from '../repositories/drizzle/drizzle-repositories';
import { createDrizzleProxy, createTauriCommandDatabase } from './client';
import { products } from './schema';
import {
  TauriTransactionRunner,
  type CheckoutTransactionSession,
  type SqlStatement,
  type TransactionInvoker,
} from './transactions';

type InvokeArgs = Record<string, unknown>;

interface RecordedCall {
  command: string;
  args?: InvokeArgs;
}

function createInvoker(
  handler?: (command: string, args?: InvokeArgs) => unknown,
): { invoker: TransactionInvoker; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const invoker: TransactionInvoker = {
    async invoke<T>(command: string, args?: InvokeArgs): Promise<T> {
      calls.push({ command, args });
      return (handler ? handler(command, args) : undefined) as T;
    },
  };
  return { invoker, calls };
}

function createPluginDatabase(rows: Array<Record<string, unknown>> = []) {
  const executed: string[] = [];
  return {
    executed,
    database: {
      async select<T>(_query: string, _bindValues?: unknown[]): Promise<T> {
        return rows as unknown as T;
      },
      async execute(query: string, _bindValues?: unknown[]) {
        executed.push(query);
        return { rowsAffected: 0 };
      },
    },
  };
}

describe('TauriTransactionRunner', () => {
  it('sends a write batch to the native execute_transaction command', async () => {
    const { invoker, calls } = createInvoker();
    const runner = new TauriTransactionRunner(invoker);
    const statements: SqlStatement[] = [
      { sql: 'insert into "products" ("id") values (?)', params: ['p1'] },
      { sql: 'update "products" set "stock" = ? where "id" = ?', params: [1, 'p1'] },
    ];

    await runner.runBatch(statements);

    expect(calls).toEqual([{ command: 'execute_transaction', args: { statements } }]);
  });

  it('keeps the native session active while the unit of work runs', async () => {
    const { invoker, calls } = createInvoker((command) =>
      command === 'begin_transaction' ? 'tx-1' : undefined,
    );
    const runner = new TauriTransactionRunner(invoker);
    const seen: Array<string | null> = [];

    const result = await runner.run(async () => {
      seen.push(runner.activeSessionId);
      return 42;
    });

    expect(result).toBe(42);
    expect(seen).toEqual(['tx-1']);
    expect(runner.activeSessionId).toBeNull();
    expect(calls.map((call) => call.command)).toEqual([
      'begin_transaction',
      'commit_transaction',
    ]);
  });

  it('rolls back and clears the session when the unit of work fails', async () => {
    const { invoker, calls } = createInvoker((command) =>
      command === 'begin_transaction' ? 'tx-2' : undefined,
    );
    const runner = new TauriTransactionRunner(invoker);

    await expect(
      runner.run(async () => {
        throw new Error('sale failed');
      }),
    ).rejects.toThrow('sale failed');

    expect(calls.map((call) => call.command)).toEqual([
      'begin_transaction',
      'rollback_transaction',
    ]);
    expect(runner.activeSessionId).toBeNull();
  });

  it('rejects executeActive without a session', async () => {
    const runner = new TauriTransactionRunner(createInvoker().invoker);

    await expect(runner.executeActive({ sql: 'select 1', params: [] })).rejects.toThrow(
      'TRANSACTION_NOT_ACTIVE',
    );
  });

  it('serializes overlapping units of work', async () => {
    let active = 0;
    let maxConcurrent = 0;
    const { invoker, calls } = createInvoker((command) => {
      if (command === 'begin_transaction') {
        active += 1;
        maxConcurrent = Math.max(maxConcurrent, active);
        return `tx-${calls.length}`;
      }
      if (command === 'commit_transaction' || command === 'rollback_transaction') {
        active -= 1;
      }
      return undefined;
    });
    const runner = new TauriTransactionRunner(invoker);
    let releaseFirst: () => void = () => {};

    const first = runner.run(async () => {
      await new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      return 'first';
    });
    const second = runner.run(async () => 'second');

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(active).toBe(1);
    expect(calls.map((call) => call.command)).toEqual(['begin_transaction']);

    releaseFirst();
    await expect(first).resolves.toBe('first');
    await expect(second).resolves.toBe('second');
    expect(maxConcurrent).toBe(1);
  });
});

describe('createDrizzleProxy', () => {
  it('routes reads inside an active session through the native connection', async () => {
    const { database, executed } = createPluginDatabase();
    const { invoker, calls } = createInvoker((command) => {
      if (command === 'begin_transaction') {
        return 'tx-3';
      }
      if (command === 'execute_transaction_statement') {
        return [{ id: 'p1', name: 'Café de olla' }];
      }
      return undefined;
    });
    const transactions = new TauriTransactionRunner(invoker);
    const db = createDrizzleProxy(database, transactions);

    const rows = await transactions.run(async () =>
      db.select({ id: products.id, name: products.name }).from(products),
    );

    expect(rows).toEqual([{ id: 'p1', name: 'Café de olla' }]);
    expect(executed).toEqual([]);

    const statementCall = calls.find(
      (call) => call.command === 'execute_transaction_statement',
    );
    expect(statementCall?.args).toMatchObject({ sessionId: 'tx-3', params: [] });
  });

  it('routes writes inside an active session through the native connection', async () => {
    const { database, executed } = createPluginDatabase();
    const { invoker, calls } = createInvoker((command) => {
      if (command === 'begin_transaction') {
        return 'tx-4';
      }
      return [];
    });
    const transactions = new TauriTransactionRunner(invoker);
    const db = createDrizzleProxy(database, transactions);

    await transactions.run(() =>
      db.insert(products).values({
        id: 'p3',
        name: 'Producto nuevo',
        priceCents: 1_500,
        createdAt: new Date(0),
        updatedAt: new Date(0),
      }),
    );

    expect(executed).toEqual([]);
    const statementCall = calls.find(
      (call) => call.command === 'execute_transaction_statement',
    );
    expect(statementCall?.args).toMatchObject({ sessionId: 'tx-4' });
    expect(statementCall?.args?.sql).toMatch(/^insert into "products"/);
    expect(statementCall?.args?.params).toContain('p3');
    expect(statementCall?.args?.params).toContain(1_500);
  });

  it('uses the plugin commands when no session is active', async () => {
    const { database } = createPluginDatabase([{ id: 'p2', name: 'Fuera de sesión' }]);
    const transactions = new TauriTransactionRunner(createInvoker().invoker);
    const db = createDrizzleProxy(database, transactions);

    const rows = await db.select({ id: products.id, name: products.name }).from(products);

    expect(rows).toEqual([{ id: 'p2', name: 'Fuera de sesión' }]);
  });
});

describe('createTauriCommandDatabase', () => {
  it('routes autocommit writes and reads through the native execute_statement command', async () => {
    const { invoker, calls } = createInvoker((command) => {
      if (command === 'execute_statement') {
        return [{ id: 'p1' }];
      }
      return undefined;
    });
    const database = createTauriCommandDatabase(invoker);

    await database.execute('insert into "products" ("id") values (?)', ['p1']);
    const rows = await database.select<Array<Record<string, unknown>>>(
      'select "id" from "products"',
      [],
    );

    expect(rows).toEqual([{ id: 'p1' }]);
    expect(calls).toEqual([
      {
        command: 'execute_statement',
        args: { sql: 'insert into "products" ("id") values (?)', params: ['p1'] },
      },
      {
        command: 'execute_statement',
        args: { sql: 'select "id" from "products"', params: [] },
      },
    ]);
  });
});

describe('DrizzleCheckoutUnitOfWork', () => {
  it('delegates transaction control to the native session', async () => {
    let sessions = 0;
    const session: CheckoutTransactionSession = {
      async run<T>(work: () => Promise<T>): Promise<T> {
        sessions += 1;
        return work();
      },
    };
    const unitOfWork = new DrizzleCheckoutUnitOfWork(
      createDrizzleProxy(createPluginDatabase().database),
      session,
    );

    await expect(unitOfWork.run(async () => 'ok')).resolves.toBe('ok');
    expect(sessions).toBe(1);
  });

  it('keeps the proxy fallback for single-connection drivers', async () => {
    const { database, executed } = createPluginDatabase();
    const unitOfWork = new DrizzleCheckoutUnitOfWork(createDrizzleProxy(database));

    await expect(unitOfWork.run(async () => 7)).resolves.toBe(7);
    expect(executed).toEqual(['BEGIN IMMEDIATE', 'COMMIT']);
  });

  it('rolls back through the proxy fallback when the work fails', async () => {
    const { database, executed } = createPluginDatabase();
    const unitOfWork = new DrizzleCheckoutUnitOfWork(createDrizzleProxy(database));

    await expect(
      unitOfWork.run(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(executed).toEqual(['BEGIN IMMEDIATE', 'ROLLBACK']);
  });
});
