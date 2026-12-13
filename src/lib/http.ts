/**
 * Request/response helpers shared by every API route.
 */
import { NextResponse } from 'next/server';
import { requestOriginAllowed } from './auth';

export function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export function requireSameOrigin(req: Request): NextResponse | null {
  if (!requestOriginAllowed(req)) {
    return jsonError('Cross-site request blocked.', 403);
  }
  return null;
}

export async function readJsonBody<T>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

export function asTrimmedString(value: unknown, maxLength = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function asOptionalString(
  value: unknown,
  maxLength = 2000
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

export function asFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
