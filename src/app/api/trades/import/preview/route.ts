import { NextRequest, NextResponse } from 'next/server';
import { guardOwner } from '@/lib/api-guard';
import { jsonError } from '@/lib/http';
import { previewImport, resolveOwnedAccount, toAccountRef } from '@/lib/services/journal';

export const dynamic = 'force-dynamic';

/**
 * Parses a broker report and classifies each row against the *target account's*
 * existing trades. Supports multipart file upload, pasted text and raw JSON.
 */
export async function POST(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;

  try {
    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const account = await resolveOwnedAccount(
        guard.owner.id,
        String(form.get('accountId') || '')
      );
      if (!account) return jsonError('Account not found for this Jay Journal owner.', 404);

      const file = form.get('file');
      const rawText = form.get('rawText');
      const tzParam = form.get('timezoneOffsetHours');

      const preview = await previewImport(toAccountRef(account), {
        fileName: file instanceof File ? file.name : 'pasted-report.txt',
        fileBuffer:
          file instanceof File ? Buffer.from(await file.arrayBuffer()) : undefined,
        rawText: typeof rawText === 'string' ? rawText : undefined,
        timezoneOffsetHours:
          tzParam !== null && tzParam !== '' ? Number(tzParam) : undefined,
        defaultSetup: form.get('defaultSetup') ? String(form.get('defaultSetup')) : undefined,
        defaultTimeframe:
          form.get('defaultTimeframe') !== null
            ? String(form.get('defaultTimeframe')) || null
            : undefined,
      });
      return NextResponse.json(preview);
    }

    const body = (await req.json()) as {
      rawText?: string;
      fileName?: string;
      accountId?: string;
      timezoneOffsetHours?: number;
      defaultSetup?: string;
      defaultTimeframe?: string | null;
    };
    const account = await resolveOwnedAccount(guard.owner.id, body.accountId);
    if (!account) return jsonError('Account not found for this Jay Journal owner.', 404);
    if (!body.rawText || !body.rawText.trim()) {
      return jsonError('Paste a broker report or JSON backup first.', 400);
    }

    const preview = await previewImport(toAccountRef(account), {
      rawText: body.rawText,
      fileName: body.fileName || 'pasted-report.txt',
      timezoneOffsetHours:
        typeof body.timezoneOffsetHours === 'number'
          ? body.timezoneOffsetHours
          : undefined,
      defaultSetup: body.defaultSetup,
      defaultTimeframe: body.defaultTimeframe,
    });
    return NextResponse.json(preview);
  } catch (err) {
    return jsonError(
      err instanceof Error ? err.message : 'Failed to parse trade report.',
      500
    );
  }
}
