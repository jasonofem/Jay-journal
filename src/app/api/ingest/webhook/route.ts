import { NextRequest, NextResponse } from 'next/server';
import { accountByToken, getDbMode, getDbModeMessage, touchAccountToken } from '@/lib/db';
import { ingestWebhookPayload } from '@/lib/services/journal';

export const dynamic = 'force-dynamic';

/**
 * MT5 Expert Advisor / Python watcher ingestion endpoint.
 * Authenticate with `Authorization: Bearer jj_...` or `x-jj-token: jj_...`.
 *
 * The token alone decides which account receives the payload. It is never
 * influenced by whatever the browser has selected, and rotating a token makes
 * the previous one fail immediately.
 *
 * Accepts either a raw MT4/MT5 HTML/CSV/TSV report body, or JSON in the shape
 * `{ trades: [...] }` / `{ rawReport: "...", fileName?: "..." }`.
 */
export async function POST(req: NextRequest) {
  if (getDbMode() === 'unconfigured') {
    return NextResponse.json(
      { error: getDbModeMessage() || 'Database not configured.' },
      { status: 503 }
    );
  }

  const authHeader = req.headers.get('authorization') || '';
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const token =
    bearerToken || (req.headers.get('x-jj-token') || '').trim();

  if (!token) {
    return NextResponse.json(
      {
        error:
          'Missing sync token. Send Authorization: Bearer <token> or x-jj-token: <token>.',
      },
      { status: 401 }
    );
  }

  const resolved = await accountByToken(token);
  if (!resolved) {
    return NextResponse.json({ error: 'Invalid or rotated sync token.' }, { status: 401 });
  }

  try {
    const rawBody = await req.text();
    if (!rawBody.trim()) {
      return NextResponse.json({ error: 'Empty sync payload.' }, { status: 400 });
    }

    const result = await ingestWebhookPayload(
      resolved.account,
      rawBody,
      req.headers.get('content-type') || ''
    );

    await touchAccountToken(resolved.account.id, new Date().toISOString()).catch(
      () => undefined
    );

    return NextResponse.json({
      ok: true,
      accountId: result.accountId,
      accountName: result.accountName,
      strategyName: result.strategyName,
      detectedFormat: result.detectedFormat,
      insertedCount: result.insertedCount,
      updatedCount: result.updatedCount,
      skippedCount: result.skippedCount,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Webhook ingestion failed.' },
      { status: 400 }
    );
  }
}

/** Lets a script verify a token without ingesting anything. */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : (req.headers.get('x-jj-token') || '').trim();
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Missing sync token.' }, { status: 401 });
  }
  const resolved = await accountByToken(token);
  if (!resolved) {
    return NextResponse.json({ ok: false, error: 'Invalid or rotated sync token.' }, { status: 401 });
  }
  return NextResponse.json({
    ok: true,
    accountId: resolved.account.id,
    accountName: resolved.account.accountName,
    strategyName: resolved.account.strategyName,
    currency: resolved.account.currency,
  });
}
