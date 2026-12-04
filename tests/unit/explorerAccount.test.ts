/* explorerAccount.test.ts: what GET /api/explorer/account answers (src/lib/explorer/account.ts) and
   the explorer's network ids (src/lib/explorer/networks.ts). The caller is found by the `ak`
   account whose accountId is the token's `sub`, never by email; the rest maps the caller's own
   organizations, wallets and charges into the explorer's contract. */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import {
  AUTHENTIK_PROVIDER_ID,
  EXPLORER_PAYMENTS_LIMIT,
  akAccountQuery,
  assetCode,
  buildExplorerAccount,
  emptyExplorerAccount,
  findExplorerUserId,
  productOf,
  toExplorerPayments,
  toExplorerWallets,
  userIdFromAccounts,
  withTimeout,
  type AkAccountQuery,
  type IntentInput,
  type WalletRow,
} from '@/lib/explorer/account';
import { EXPLORER_NETWORK_IDS, explorerNetworkId } from '@/lib/explorer/networks';
import { isServerOnlyRoute } from '@/lib/server-only-routes';
import { PAYMENT_NETWORK_IDS } from '@/lib/chains';

const SUB = '3f6c1b2a-9d4e-4f5a-8b7c-1d2e3f4a5b6c';

/* ------------------------------------------------------------ the caller */

/* A fake `account` table beside a `user` table with emails. The fake findMany answers only the
   query shape the module may send: where {providerId, accountId}, select {userId}. Anything else
   (an email, an OR, a relation filter) throws, so a lookup that drifts toward email fails here. */
function fakeDb() {
  const users = [
    { id: 'u_alice', email: 'alice@example.com' },
    { id: 'u_victim', email: 'victim@example.com' },
  ];
  const accounts = [
    { providerId: 'ak', accountId: SUB, userId: 'u_alice' },
    // A row from before 2026-10-31, when the provider's sub was the email.
    { providerId: 'ak', accountId: 'victim@example.com', userId: 'u_victim' },
    { providerId: 'credential', accountId: 'f0e1d2c3-b4a5-4968-8776-655443322110', userId: 'u_victim' },
  ];
  const queries: AkAccountQuery[] = [];
  const findMany = async (query: AkAccountQuery) => {
    queries.push(query);
    assert.deepEqual(Object.keys(query.where).sort(), ['accountId', 'providerId']);
    assert.deepEqual(query.select, { userId: true });
    return accounts
      .filter((a) => a.providerId === query.where.providerId && a.accountId === query.where.accountId)
      .slice(0, query.take)
      .map((a) => ({ userId: a.userId }));
  };
  return { users, accounts, queries, findMany };
}

test('the caller is the user of the ak account whose accountId is the sub', async () => {
  const db = fakeDb();
  assert.equal(await findExplorerUserId(db.findMany, SUB), 'u_alice');
  assert.deepEqual(db.queries, [{ where: { providerId: 'ak', accountId: SUB }, select: { userId: true }, take: 10 }]);
  assert.equal(AUTHENTIK_PROVIDER_ID, 'ak');
});

test('the lookup never touches email', async () => {
  const query = akAccountQuery(SUB);
  assert.equal(JSON.stringify(query).toLowerCase().includes('email'), false);
  // A sub equal to someone's email finds nobody unless an ak row is keyed by exactly that string,
  // which the token check refuses before this (a sub must be a UUID): see explorerToken.test.ts.
  const db = fakeDb();
  assert.equal(await findExplorerUserId(db.findMany, 'alice@example.com'), null);
  // An unknown UUID, another provider's accountId, or an empty sub: nobody.
  assert.equal(await findExplorerUserId(db.findMany, '00000000-0000-4000-8000-000000000000'), null);
  assert.equal(await findExplorerUserId(db.findMany, 'f0e1d2c3-b4a5-4968-8776-655443322110'), null);
  assert.equal(await findExplorerUserId(db.findMany, ''), null);
  for (const q of db.queries) assert.equal(JSON.stringify(q).toLowerCase().includes('email'), false);
});

test('rows naming more than one user are nobody (fail closed)', () => {
  assert.equal(userIdFromAccounts([]), null);
  assert.equal(userIdFromAccounts([{ userId: 'u1' }]), 'u1');
  assert.equal(userIdFromAccounts([{ userId: 'u1' }, { userId: 'u1' }]), 'u1');
  assert.equal(userIdFromAccounts([{ userId: 'u1' }, { userId: 'u2' }]), null);
  assert.equal(userIdFromAccounts([{ userId: '' }]), null);
});

/* ------------------------------------------------------------- networks */

test('every network maps to an explorer id or to none, and every explorer id is reachable', () => {
  const known = new Set<string>(EXPLORER_NETWORK_IDS);
  const reached = new Set<string>();
  for (const chain of PAYMENT_NETWORK_IDS) {
    for (const tier of ['public', 'testnet'] as const) {
      const id = explorerNetworkId(chain, tier);
      if (id === null) continue;
      assert.ok(known.has(id), `${chain}/${tier} -> ${id} is not an explorer network`);
      reached.add(id);
    }
  }
  assert.deepEqual([...reached].sort(), [...known].sort());
  assert.equal(EXPLORER_NETWORK_IDS.length, 36);
});

test('mainnet ids are the chain, test networks their own names', () => {
  assert.equal(explorerNetworkId('stellar', 'public'), 'stellar');
  assert.equal(explorerNetworkId('stellar', 'testnet'), 'stellar-testnet');
  assert.equal(explorerNetworkId('solana', 'testnet'), 'solana-devnet');
  assert.equal(explorerNetworkId('eth', 'public'), 'ethereum');
  assert.equal(explorerNetworkId('eth', 'testnet'), 'ethereum-sepolia');
  assert.equal(explorerNetworkId('bsc', 'public'), 'bnb');
  assert.equal(explorerNetworkId('pol', 'testnet'), 'polygon-amoy');
  assert.equal(explorerNetworkId('avax', 'testnet'), 'avalanche-fuji');
  assert.equal(explorerNetworkId('bera', 'testnet'), 'berachain-bepolia');
  assert.equal(explorerNetworkId('hood', 'public'), 'robinhood');
  assert.equal(explorerNetworkId('btc', 'public'), null);
  assert.equal(explorerNetworkId('hypercore', 'public'), null);
  assert.equal(explorerNetworkId('constructor', 'public'), null);
  assert.equal(explorerNetworkId('__proto__', 'public'), null);
  assert.equal(explorerNetworkId(null, 'public'), null);
});

/* ---------------------------------------------------- organizations, wallets */

const ORG_A = 'org_a';
const ORG_B = 'org_b';
const STELLAR = 'GCKFBEIYV2U22IO2BJ4KVJOIP7XPWQGQFKKWXR6DOSJBV7STMAQSMTGG';
const MONAD = '0xabcdef0123456789abcdef0123456789abcdef01';
const SOLANA = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';

const walletRows: WalletRow[] = [
  { orgId: ORG_B, chain: 'monad', address: MONAD, label: null },
  { orgId: ORG_A, chain: 'stellar', address: STELLAR, label: ' Treasury ' },
  { orgId: 'org_not_mine', chain: 'stellar', address: STELLAR, label: 'Someone else' },
  { orgId: ORG_A, chain: 'btc', address: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', label: 'Cold' },
  { orgId: ORG_B, chain: 'stellar', address: STELLAR, label: 'Shared' },
];

test('wallets follow the organizations order, mainnet ids, only the caller\'s organizations', () => {
  const wallets = toExplorerWallets(walletRows, [ORG_A, ORG_B]);
  assert.deepEqual(wallets, [
    { chain: 'stellar', network: 'stellar', address: STELLAR, label: 'Treasury', source: 'organization', organizationId: ORG_A },
    { chain: 'btc', network: null, address: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', label: 'Cold', source: 'organization', organizationId: ORG_A },
    { chain: 'monad', network: 'monad', address: MONAD, label: null, source: 'organization', organizationId: ORG_B },
    { chain: 'stellar', network: 'stellar', address: STELLAR, label: 'Shared', source: 'organization', organizationId: ORG_B },
  ]);
});

/* ------------------------------------------------------------- payments */

let n = 0;
function intent(overrides: Partial<IntentInput> = {}): IntentInput {
  n++;
  return {
    id: `pi_${n}`,
    kind: 'PAY',
    chain: 'stellar',
    network: 'public',
    status: 'PENDING',
    destination: STELLAR,
    amount: '10.5',
    asset: 'native',
    txHash: null,
    msg: null,
    createdAt: new Date(Date.UTC(2026, 11, 1, 12, 0, n)).toISOString(),
    ...overrides,
  } as IntentInput;
}

test('a charge maps into the explorer contract', () => {
  const wallets = toExplorerWallets(walletRows, [ORG_A, ORG_B]);
  const products = [{ id: 'prod_1', name: 'Pro plan' }];
  const [payment] = toExplorerPayments(
    [{ intents: [intent({ id: 'pi_x', status: 'SUCCEEDED', txHash: 'ab'.repeat(32), msg: 'Pro plan', createdAt: '2026-12-01T10:00:00Z' })], products }],
    wallets,
  );
  assert.deepEqual(payment, {
    id: 'pi_x',
    organizationId: ORG_A,
    product: { id: 'prod_1', name: 'Pro plan' },
    kind: 'payment-link',
    network: 'stellar',
    txHash: 'ab'.repeat(32),
    amount: '10.5',
    asset: 'XLM',
    status: 'succeeded',
    createdAt: '2026-12-01T10:00:00.000Z',
  });
});

test('the receiving organization is the one holding the destination wallet (EVM in any case), else null', () => {
  const wallets = toExplorerWallets(walletRows, [ORG_A, ORG_B]);
  const payments = toExplorerPayments(
    [
      {
        intents: [
          intent({ id: 'evm', chain: 'monad', destination: MONAD.toUpperCase().replace('0X', '0x'), asset: 'native' }),
          intent({ id: 'elsewhere', destination: 'GDQP2KPQGKIHYJGXNUIYOMHARUARCA7DJT5FO2FFOOKY3B2WSQHG4W37' }),
          intent({ id: 'wrong-chain', chain: 'solana', destination: STELLAR }),
          intent({ id: 'shared' }),
        ],
        products: [],
      },
    ],
    wallets,
  );
  const byId = Object.fromEntries(payments.map((p) => [p.id, p.organizationId]));
  assert.equal(byId.evm, ORG_B);
  assert.equal(byId.elsewhere, null);
  assert.equal(byId['wrong-chain'], null);
  // A wallet two of the caller's organizations hold goes to the first of them (their order).
  assert.equal(byId.shared, ORG_A);
});

test('test networks, transactions, open amounts and assets', () => {
  const [tx, open, usdc, deposit] = toExplorerPayments(
    [
      {
        intents: [
          intent({ id: 'tx', kind: 'TX', network: 'testnet', createdAt: '2026-12-01T00:00:04Z' }),
          intent({ id: 'open', chain: 'solana', network: 'testnet', destination: SOLANA, amount: null, asset: 'native', createdAt: '2026-12-01T00:00:03Z' }),
          intent({ id: 'usdc', asset: 'USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN', amount: 'abc', createdAt: '2026-12-01T00:00:02Z' }),
          intent({ id: 'deposit', chain: 'eth', network: 'public', destination: MONAD, asset: 'USDT', createdAt: '2026-12-01T00:00:01Z' }),
        ],
        products: [],
      },
    ],
    [],
  );
  assert.equal(tx.kind, 'transaction');
  assert.equal(tx.network, 'stellar-testnet');
  assert.equal(open.network, 'solana-devnet');
  assert.equal(open.amount, null);
  assert.equal(open.asset, 'SOL');
  assert.equal(usdc.asset, 'USDC');
  assert.equal(usdc.amount, null);
  assert.equal(deposit.network, 'ethereum');
  assert.equal(deposit.asset, 'USDT');
  assert.equal(assetCode('arc', 'native'), 'USDC');
  assert.equal(assetCode('nowhere', ''), null);
});

test('a product only when exactly one product has the link\'s message as its name', () => {
  const products = [
    { id: 'p1', name: 'Coffee beans' },
    { id: 'p2', name: 'Starter kit' },
    { id: 'p3', name: 'Starter kit' },
  ];
  assert.deepEqual(productOf({ msg: ' Coffee beans ' }, products), { id: 'p1', name: 'Coffee beans' });
  assert.equal(productOf({ msg: 'Starter kit' }, products), null);
  assert.equal(productOf({ msg: 'Gift card' }, products), null);
  assert.equal(productOf({ msg: null }, products), null);
  // A product of the other environment never matches.
  const [payment] = toExplorerPayments([{ intents: [intent({ msg: 'Coffee beans' })], products: [] }, { intents: [], products }], []);
  assert.equal(payment.product, null);
});

test('newest first across environments, at most the limit, no duplicates, unreadable rows dropped', () => {
  const prod = Array.from({ length: 40 }, (_, i) => intent({ id: `prod_${i}`, createdAt: new Date(Date.UTC(2026, 10, 1) + i * 120_000).toISOString() }));
  const dev = Array.from({ length: 40 }, (_, i) => intent({ id: `dev_${i}`, network: 'testnet', createdAt: new Date(Date.UTC(2026, 10, 1) + i * 120_000 + 60_000).toISOString() }));
  const junk = [intent({ id: 'bad-date', createdAt: 'yesterday' }), intent({ id: '' }), { ...prod[0] }];
  const payments = toExplorerPayments([{ intents: [...prod, ...junk], products: [] }, { intents: dev, products: [] }], []);
  assert.equal(EXPLORER_PAYMENTS_LIMIT, 50);
  assert.equal(payments.length, 50);
  assert.equal(payments[0].id, 'dev_39');
  assert.equal(payments[1].id, 'prod_39');
  for (let i = 1; i < payments.length; i++) assert.ok(payments[i - 1].createdAt >= payments[i].createdAt);
  assert.equal(new Set(payments.map((p) => p.id)).size, payments.length);
  assert.equal(payments.some((p) => p.id === 'bad-date' || p.id === ''), false);
});

/* ------------------------------------------------------------- answer */

test('the answer has exactly the contract\'s keys, partial only when a source failed', () => {
  const full = buildExplorerAccount({
    organizations: [
      { id: ORG_A, name: 'Northwind Traders' },
      { id: ORG_B, name: 'Blue Harbor Studio' },
    ],
    wallets: walletRows,
    sources: [{ intents: [intent({ id: 'only' })], products: [] }],
    partial: false,
  });
  assert.deepEqual(Object.keys(full), ['organizations', 'wallets', 'payments']);
  assert.deepEqual(full.organizations, [
    { id: ORG_A, name: 'Northwind Traders' },
    { id: ORG_B, name: 'Blue Harbor Studio' },
  ]);
  assert.equal(full.wallets.length, 4);
  assert.equal(full.payments[0].organizationId, ORG_A);

  const partial = buildExplorerAccount({ organizations: [], wallets: [], sources: [], partial: true });
  assert.deepEqual(partial, { organizations: [], wallets: [], payments: [], partial: true });
  assert.deepEqual(emptyExplorerAccount(), { organizations: [], wallets: [], payments: [] });
});

test('a slow source times out instead of holding the answer', async () => {
  assert.equal(await withTimeout(Promise.resolve('fast'), 50), 'fast');
  await assert.rejects(withTimeout(new Promise(() => {}), 20), /timed out/);
});

/* ------------------------------------------------- server-to-server path */

test('the explorer routes are server-to-server (no CORS), nothing else is', () => {
  assert.equal(isServerOnlyRoute('/api/explorer/account'), true);
  assert.equal(isServerOnlyRoute('/api/explorer/account/'), true);
  assert.equal(isServerOnlyRoute('/API/Explorer/Account'), true);
  assert.equal(isServerOnlyRoute('/api/explorer'), true);
  assert.equal(isServerOnlyRoute('/api/explorers'), false);
  assert.equal(isServerOnlyRoute('/api/organizations'), false);
  assert.equal(isServerOnlyRoute('/api/nav-session'), false);
});
