import { NextRequest, NextResponse } from 'next/server';
import { guardOwner } from '@/lib/api-guard';
import { jsonError, readJsonBody } from '@/lib/http';
import {
  loadExampleTrades,
  resolveOwnedAccount,
  restoreAccountBackup,
  toAccountRef,
  wipeAccountTrades,
} from '@/lib/services/journal';

export const dynamic = 'force-dynamic';

type BulkAction = 'load_examples' | 'wipe_examples' | 'wipe_all' | 'restore_json';

/**
 * Account-scoped bulk utilities. Every action resolves an explicit accountId and
 * requires the exact account name as confirmation for any destructive path, so
 * a wipe can only ever touch the account the owner typed.
 */
export async function POST(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<{
    action?: BulkAction;
    accountId?: string;
    confirmName?: string;
    jsonPayload?: string;
  }>(req);
  if (!body) return jsonError('Invalid request body.', 400);

  const account = await resolveOwnedAccount(guard.owner.id, body.accountId);
  if (!account) return jsonError('Account not found for this Jay Journal owner.', 404);
  const ref = toAccountRef(account);

  switch (body.action) {
    case 'load_examples': {
      const added = await loadExampleTrades(ref);
      return NextResponse.json({ ok: true, added });
    }
    case 'wipe_examples': {
      if ((body.confirmName || '').trim() !== account.accountName) {
        return jsonError(
          `Type the exact account name "${account.accountName}" to confirm this wipe.`,
          400
        );
      }
      const deleted = await wipeAccountTrades(ref, 'examples');
      return NextResponse.json({ ok: true, deleted });
    }
    case 'wipe_all': {
      if ((body.confirmName || '').trim() !== account.accountName) {
        return jsonError(
          `Type the exact account name "${account.accountName}" to confirm this wipe.`,
          400
        );
      }
      const deleted = await wipeAccountTrades(ref, 'all');
      return NextResponse.json({ ok: true, deleted });
    }
    case 'restore_json': {
      if (!body.jsonPayload || !body.jsonPayload.trim()) {
        return jsonError('Paste or upload a Jay Journal JSON backup first.', 400);
      }
      const result = await restoreAccountBackup(ref, body.jsonPayload);
      return NextResponse.json({
        ok: true,
        ...result,
        target: { accountName: account.accountName, strategyName: account.strategyName },
      });
    }
    default:
      return jsonError('Unknown action.', 400);
  }
}
