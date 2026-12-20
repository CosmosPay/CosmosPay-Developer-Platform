import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromStroops, minimumOut, sharePrice, sharesForAmount, toStroops, valueOfShares, YIELD_VAULT } from '@/lib/yield-vault';

// The vault as read on mainnet (2026-12-20): 972.73 USDC managed for 918.03 shares.
const STATE = { totalAmount: 9727303921n, totalSupply: 9180323522n };

test('amounts go to 7-decimal stroops and back', () => {
  assert.equal(toStroops('12.5'), 125000000n);
  assert.equal(toStroops('0.0000001'), 1n);
  assert.equal(toStroops(' 3 '), 30000000n);
  assert.equal(toStroops('0'), null);
  assert.equal(toStroops('1.00000001'), null, 'an eighth decimal is refused');
  assert.equal(toStroops('-1'), null);
  assert.equal(toStroops('1e3'), null);
  assert.equal(fromStroops(125000000n), '12.5');
  assert.equal(fromStroops(1n), '0.0000001');
  assert.equal(fromStroops(0n), '0');
});

test('shares are valued at the vault rate, rounded in the vault favour', () => {
  assert.equal(sharePrice(STATE), '1.0595818');
  assert.equal(sharePrice({ totalAmount: 0n, totalSupply: 0n }), '1', 'one before any share exists');
  const shares = 100000000n; // 10 shares
  assert.equal(valueOfShares(shares, STATE), (shares * STATE.totalAmount) / STATE.totalSupply);
  assert.equal(valueOfShares(0n, STATE), 0n);
  assert.equal(valueOfShares(shares, { totalAmount: 5n, totalSupply: 0n }), 0n);
});

test('a withdrawal burns enough shares to pay the amount, never more than held', () => {
  const held = 500000000n;
  const want = 100000000n; // 10 USDC
  const burn = sharesForAmount(want, STATE, held);
  assert.ok(valueOfShares(burn, STATE) >= want, 'the shares burned pay out at least the amount');
  assert.ok(valueOfShares(burn - 1n, STATE) < want, 'one share less would not');
  assert.equal(sharesForAmount(10n ** 12n, STATE, held), held, 'capped at what the account holds');
  assert.equal(sharesForAmount(0n, STATE, held), 0n);
});

test('the minimum out leaves 1% for the vault to move', () => {
  const burn = 100000000n;
  const value = valueOfShares(burn, STATE);
  assert.equal(minimumOut(burn, STATE), (value * 9900n) / 10000n);
  assert.equal(minimumOut(burn, STATE, 0), value);
});

test('the vault is the mainnet USDC one', () => {
  assert.match(YIELD_VAULT.contract, /^C[A-Z2-7]{55}$/);
  assert.match(YIELD_VAULT.asset, /^C[A-Z2-7]{55}$/);
  assert.equal(YIELD_VAULT.decimals, 7);
});
