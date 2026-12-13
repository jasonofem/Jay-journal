import ExcelJS from 'exceljs';
import type { ComputedTrade, DashboardMetrics } from './types';
import type { AccountRef } from './services/journal';

/**
 * Builds a Jay Journal workbook for a single account. The account name and the
 * strategy being tested are stamped on every sheet header so an exported file
 * can never be mistaken for another account's history.
 */
function addSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  rows: unknown[][]
): void {
  const sheet = workbook.addWorksheet(name);
  rows.forEach((row) => {
    sheet.addRow(row as ExcelJS.CellValue[]);
  });
}

/** Builds a `.xlsx` buffer using ExcelJS (MIT-licensed). */
export async function buildAccountWorkbookBuffer(
  account: AccountRef,
  ownerName: string,
  trades: ComputedTrade[],
  metrics: DashboardMetrics
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Jay Journal';
  wb.created = new Date();
  const generatedAt = new Date().toISOString();

  addSheet(wb, '00_Summary', [
    ['JAY JOURNAL — PERFORMANCE SUMMARY'],
    ['Account', account.accountName],
    ['Strategy', account.strategyName],
    ['Owner', ownerName],
    ['Currency', account.currency],
    ['Starting Balance', account.initialCapital],
    ['Current Equity', Number(metrics.currentEquity.toFixed(2))],
    ['Total Net P&L', Number(metrics.totalNetPnl.toFixed(2))],
    ['ROI %', `${metrics.roiPct.toFixed(2)}%`],
    ['Closed Trades', metrics.closedCount],
    ['Open Trades', metrics.openCount],
    ['Wins', metrics.wins],
    ['Losses', metrics.losses],
    ['Breakeven', metrics.breakeven],
    ['Win Rate', metrics.winRate !== null ? `${metrics.winRate.toFixed(2)}%` : '—'],
    [
      'Profit Factor',
      metrics.profitFactorInfinite
        ? '∞'
        : metrics.profitFactor !== null
          ? metrics.profitFactor.toFixed(2)
          : '—',
    ],
    ['Average Win', metrics.averageWin !== null ? Number(metrics.averageWin.toFixed(2)) : '—'],
    ['Average Loss', metrics.averageLoss !== null ? Number(metrics.averageLoss.toFixed(2)) : '—'],
    ['Largest Win', metrics.largestWin !== null ? Number(metrics.largestWin.toFixed(2)) : '—'],
    ['Largest Loss', metrics.largestLoss !== null ? Number(metrics.largestLoss.toFixed(2)) : '—'],
    ['Max Drawdown', Number(metrics.maxDrawdown.toFixed(2))],
    ['Max Drawdown %', `${metrics.maxDrawdownPct.toFixed(2)}%`],
    ['Generated At', generatedAt],
  ]);

  addSheet(wb, '01_Settings', [
    ['Field', 'Value'],
    ['Account', account.accountName],
    ['Strategy', account.strategyName],
    ['Strategy Description', account.strategyDescription || '—'],
    ['Owner', ownerName],
    ['Starting Balance', account.initialCapital],
    ['Account Currency', account.currency],
    ['Default Risk %', account.defaultRiskPct],
    ['Breakeven Threshold', account.breakevenThreshold],
    ['Daily Loss Limit %', account.dailyLossLimitPct],
    ['Timezone Offset (UTC+)', account.timezoneOffsetHours],
    ['Note', 'P&L tagged "estimated" is calculated from entry/exit prices, not reported by the broker.'],
  ]);

  const tradeHeaders = [
    'S/N',
    'Entry Time & Date',
    'Day of Week',
    'Pair',
    'Position',
    'Session',
    'Lots',
    'Risk Amount',
    'Entry Price',
    'Stop Loss',
    'Take Profit',
    'Planned RR',
    'Exit Price',
    'Exit Time & Date',
    'Duration',
    'Pips',
    'Realized RR',
    'Commission',
    'Swap',
    'Net P&L',
    'P&L Source',
    'Outcome',
    'Balance After',
    'Setup',
    'Timeframe',
    'Exit Reason',
    'Followed Plan',
    'Broker Ticket',
    'Mistakes',
    'Notes',
  ];

  const tradeRows = trades.map((t) => [
    t.sn,
    t.entryDatetime,
    t.dayOfWeek,
    t.pair,
    t.position === 'Buy' ? 'Long' : 'Short',
    t.session,
    t.lots,
    t.computedRiskAmount !== null ? Number(t.computedRiskAmount.toFixed(2)) : '',
    t.entryPrice,
    t.stopLoss ?? '',
    t.takeProfit ?? '',
    t.plannedRr !== null ? Number(t.plannedRr.toFixed(2)) : '',
    t.exitPrice ?? '',
    t.exitDatetime ?? '',
    t.durationLabel,
    t.resultPips !== null ? Number(t.resultPips.toFixed(1)) : '',
    t.realizedRr !== null ? Number(t.realizedRr.toFixed(2)) : '',
    t.commission,
    t.swap,
    t.netPnl !== null ? Number(t.netPnl.toFixed(2)) : '',
    t.pnlSource,
    t.outcome,
    t.balanceAfter !== null ? Number(t.balanceAfter.toFixed(2)) : '',
    t.effectiveSetup,
    t.timeframe ?? '',
    t.exitReason ?? '',
    t.followedPlan ?? '',
    t.brokerTicket ?? '',
    t.mistakes ?? '',
    t.notes ?? '',
  ]);

  addSheet(wb, '02_Trade_Data', [tradeHeaders, ...tradeRows]);

  const breakdownRows: unknown[][] = [
    ['ACCOUNT', account.accountName],
    ['STRATEGY', account.strategyName],
    [],
    ['BY PAIR'],
    ['Pair', 'Trades', 'Wins', 'Losses', 'BE', 'Win Rate %', 'Net P&L'],
  ];
  metrics.byPair.forEach((r) =>
    breakdownRows.push([
      r.label,
      r.trades,
      r.wins,
      r.losses,
      r.be,
      Number(r.winRate.toFixed(1)),
      Number(r.netPnl.toFixed(2)),
    ])
  );
  breakdownRows.push(
    [],
    ['BY SESSION'],
    ['Session', 'Trades', 'Wins', 'Losses', 'BE', 'Win Rate %', 'Net P&L']
  );
  metrics.bySession.forEach((r) =>
    breakdownRows.push([
      r.label,
      r.trades,
      r.wins,
      r.losses,
      r.be,
      Number(r.winRate.toFixed(1)),
      Number(r.netPnl.toFixed(2)),
    ])
  );
  breakdownRows.push(
    [],
    ['BY SETUP'],
    ['Setup', 'Trades', 'Wins', 'Losses', 'BE', 'Win Rate %', 'Net P&L']
  );
  metrics.bySetup.forEach((r) =>
    breakdownRows.push([
      r.label,
      r.trades,
      r.wins,
      r.losses,
      r.be,
      Number(r.winRate.toFixed(1)),
      Number(r.netPnl.toFixed(2)),
    ])
  );

  addSheet(wb, '03_Breakdowns', breakdownRows);

  return Buffer.from(await wb.xlsx.writeBuffer());
}
