import { NextResponse } from 'next/server';
import { clearSessionCookie } from '@/lib/auth';
import { requireSameOrigin } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const originProblem = requireSameOrigin(req);
  if (originProblem) return originProblem;
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
