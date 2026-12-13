// Azazex pump.fun paper sprint repair entry.
//
// The earlier entry for this bounty held a handful of coins and never
// reached the breadth bar. The rules put every bot that misses a
// 0.01 SOL round trip on at least 20 distinct coins (with drawdown at
// most 50%) below every bot that clears it, and only 5 positions may be
// open at once. So this version is built around turnover: enter fresh
// launches in a small fixed size, leave quickly, and keep recycling the
// five slots into new mints until the breadth bar is safely cleared.
//
// Entry rules, applied only inside a short window after creation:
//   * at most 15 slots old, and the creator has not sold;
//   * nobody except the creator bought in the creation slot (a bundled
//     first slot usually means a cluster ready to dump);
//   * the creator's own first-slot buy is no more than 2.5 SOL;
//   * the curve price is at most three times the creation price;
//   * the order is a full 0.02 SOL, sent only when the per-order cap
//     (1% of the real SOL reserve) already allows that size, so every
//     fill clears the 0.01 SOL round-trip floor with room to spare.
// One concession to thin tapes: after 36,000 slots with fewer than 20
// buys sent, the bundled-launch filter loosens to allow up to three
// first-slot buyers. Qualifying late beats staying selective and
// ranking below every qualified entry.
//
// Exit rules, always the whole position in a single sell, and a mint is
// never bought twice:
//   * value up at least 15% over cost: take the profit;
//   * value down at least 12% under cost: cut it;
//   * the creator sells while we hold: leave immediately;
//   * 15 slots pass since the buy decision: time stop, whatever the mark.
// Marks come from the curve reserves less the 125 bps curve fees.
// Slippage tolerance is wide so a two-slot latency move cannot strand a
// position, and with at most 5 x 0.02 SOL at risk on 10 SOL of capital
// the drawdown guardrail is met by construction. No adds, no pyramiding,
// no clock and no randomness: the same tape always gives the same orders.

import {
  BPS,
  LAMPORTS_PER_SOL,
  runBot,
  type OrderInput,
  type Pubkey,
} from './vendor/makefun-bot.ts';

const ORDER_SIZE = (LAMPORTS_PER_SOL * 2n) / 100n; // 0.02 SOL, in lamports
const ENTRY_WINDOW = 15; // slots after creation in which a buy may start
const HOLD_LIMIT = 15; // slots after the buy decision before a time stop
const BUNDLED_LIMIT = 0; // non-creator buyers allowed in the create slot
const INSURANCE_AFTER = 36_000; // slots before the breadth concession
const INSURANCE_LIMIT = 3; // bundled-launch allowance after that point
const BREADTH_BAR = 20; // distinct coins the guardrail asks for
const CREATOR_BUY_CAP = (LAMPORTS_PER_SOL * 5n) / 2n; // 2.5 SOL
const RUNUP_CAP = 3n; // multiples of the creation price
const PROFIT_BPS = 1_500n;
const LOSS_BPS = 1_200n;
const CURVE_FEES_BPS = 125n;
const SLIPPAGE_BPS = 10_000;

type Launch = {
  creator: Pubkey;
  bornAt: number;
  quoteAtBirth: bigint;
  tokensAtBirth: bigint;
  bundledBuyers: Set<Pubkey>;
  creatorBought: bigint;
  creatorLeft: boolean;
  finished: boolean;
};

const launches = new Map<Pubkey, Launch>();
const watching = new Set<Pubkey>();
const boughtAt = new Map<Pubkey, number>();
const exitPending = new Set<Pubkey>();
let tapeStart: number | null = null;
let buysSent = 0;

// Lamports a sale of `tokens` would return against these reserves,
// after the curve takes its fees.
function saleProceeds(tokens: bigint, quote: bigint, supply: bigint): bigint {
  if (tokens <= 0n || supply <= 0n) return 0n;
  const gross = (tokens * quote) / (supply + tokens);
  const fees = (gross * CURVE_FEES_BPS + BPS - 1n) / BPS;
  return gross - fees;
}

await runBot({
  onBatch(state, batch) {
    if (tapeStart === null) tapeStart = batch.slot;
    const caps = state.hello.caps;
    const feePerTx = state.txFeeLamports();
    const orders: OrderInput[] = [];
    const orderRoom = () => caps.max_orders_per_batch - orders.length;

    // Track each launch from the tape: who created it, who else was in
    // the first slot, and whether the creator has started selling.
    for (const event of batch.events) {
      if (event.event === 'CreateEvent') {
        if (!launches.has(event.mint)) {
          launches.set(event.mint, {
            creator: event.creator,
            bornAt: event.slot,
            quoteAtBirth: BigInt(event.virtual_quote_reserves),
            tokensAtBirth: BigInt(event.virtual_token_reserves),
            bundledBuyers: new Set(),
            creatorBought: 0n,
            creatorLeft: false,
            finished: false,
          });
          watching.add(event.mint);
        }
      } else if (event.event === 'TradeEvent') {
        const launch = launches.get(event.mint);
        if (!launch) continue;
        if (event.user === launch.creator) {
          if (event.is_buy) {
            if (event.slot === launch.bornAt) {
              launch.creatorBought += BigInt(event.sol_amount);
            }
          } else {
            launch.creatorLeft = true;
          }
        } else if (event.is_buy && event.slot === launch.bornAt) {
          launch.bundledBuyers.add(event.user);
        }
      } else {
        const launch = launches.get(event.mint);
        if (launch) launch.finished = true;
        watching.delete(event.mint);
      }
    }

    // Settle fills: a completed sale closes the mint out; a refused buy
    // is dropped rather than retried, since fresh launches are plentiful
    // and every retry burns a transaction fee.
    for (const fill of batch.fills) {
      if (fill.side === 'sell') {
        exitPending.delete(fill.mint);
        if (fill.status === 'filled') boughtAt.delete(fill.mint);
      } else if (fill.status !== 'filled') {
        boughtAt.delete(fill.mint);
        const launch = launches.get(fill.mint);
        if (launch) launch.finished = true;
      }
    }

    // Exits go first so a freed slot can be reused in the same batch.
    for (const [mint, position] of state.positions) {
      if (orderRoom() <= 0) break;
      if (exitPending.has(mint)) continue;
      const curve = state.curves.get(mint);
      if (!curve || curve.complete) continue;
      const launch = launches.get(mint);
      const mark = saleProceeds(
        position.token_amount,
        curve.virtual_quote_reserves,
        curve.virtual_token_reserves,
      );
      const cost = position.cost_lamports;
      const decidedAt = boughtAt.get(mint);
      const profitHit = cost > 0n && mark * BPS >= cost * (BPS + PROFIT_BPS);
      const lossHit = cost > 0n && mark * BPS <= cost * (BPS - LOSS_BPS);
      const stale = decidedAt !== undefined && batch.slot - decidedAt >= HOLD_LIMIT;
      const creatorGone = launch !== undefined && launch.creatorLeft;
      if (!profitHit && !lossHit && !stale && !creatorGone) continue;
      exitPending.add(mint);
      if (launch) launch.finished = true;
      watching.delete(mint);
      orders.push({
        side: 'sell',
        mint,
        token_amount: position.token_amount,
        max_slippage_bps: SLIPPAGE_BPS,
      });
    }

    // Entries: spend free slots on the freshest launches that pass.
    let cash = state.freeCashLamports();
    let freeSlots = caps.max_open_positions - state.committedPositionCount();
    const insuranceOn =
      batch.slot - (tapeStart ?? batch.slot) > INSURANCE_AFTER &&
      buysSent < BREADTH_BAR;
    const bundledAllowance = insuranceOn ? INSURANCE_LIMIT : BUNDLED_LIMIT;

    for (const mint of [...watching]) {
      const launch = launches.get(mint);
      if (!launch || launch.finished) {
        watching.delete(mint);
        continue;
      }
      if (batch.slot - launch.bornAt > ENTRY_WINDOW) {
        launch.finished = true;
        watching.delete(mint);
        continue;
      }
      if (orderRoom() <= 0 || freeSlots <= 0) break;
      if (launch.creatorLeft || launch.bundledBuyers.size > bundledAllowance) {
        launch.finished = true;
        watching.delete(mint);
        continue;
      }
      if (launch.creatorBought > CREATOR_BUY_CAP) {
        launch.finished = true;
        watching.delete(mint);
        continue;
      }
      const curve = state.curves.get(mint);
      if (!curve || curve.complete) continue;
      // Price multiple without floats:
      //   quote/supply <= RUNUP_CAP * quoteAtBirth/tokensAtBirth
      const ranTooFar =
        launch.quoteAtBirth > 0n &&
        launch.tokensAtBirth > 0n &&
        curve.virtual_quote_reserves * launch.tokensAtBirth >
          RUNUP_CAP * launch.quoteAtBirth * curve.virtual_token_reserves;
      if (ranTooFar) continue; // may cool inside the window; never chase
      if (state.maxBuyLamports(mint) < ORDER_SIZE) continue; // wait for depth
      if (cash < ORDER_SIZE + feePerTx) continue;

      launch.finished = true;
      watching.delete(mint);
      buysSent += 1;
      boughtAt.set(mint, batch.slot);
      orders.push({
        side: 'buy',
        mint,
        quote_lamports: ORDER_SIZE,
        max_slippage_bps: SLIPPAGE_BPS,
      });
      cash -= ORDER_SIZE + feePerTx;
      freeSlots -= 1;
    }

    return orders;
  },
});
