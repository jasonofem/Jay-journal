import React from 'react';
import AuthGateway, { type BootstrapStatus } from '@/components/AuthGateway';
import { AccountProvider } from '@/components/account-context';
import JournalShell from '@/components/JournalShell';
import { getCurrentOwner, setupKeyRequired } from '@/lib/auth';
import { countOwners, getDbMode, getDbModeMessage, listAccountSummaries } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const dbMode = getDbMode();
  const unconfiguredMessage = getDbModeMessage();

  if (dbMode === 'unconfigured') {
    const status: BootstrapStatus = {
      dbMode,
      hasOwner: false,
      setupKeyRequired: setupKeyRequired(),
      error: unconfiguredMessage || undefined,
    };
    return <AuthGateway status={status} />;
  }

  let owner = null;
  let ownerCount = 0;
  let accounts: Awaited<ReturnType<typeof listAccountSummaries>> = [];
  let dbError: string | undefined;

  try {
    owner = await getCurrentOwner();
    ownerCount = await countOwners();
    if (owner) accounts = await listAccountSummaries(owner.id);
  } catch (err) {
    dbError = err instanceof Error ? err.message : 'Database connection failed.';
  }

  if (!owner) {
    const status: BootstrapStatus = {
      dbMode,
      hasOwner: ownerCount > 0,
      setupKeyRequired: setupKeyRequired(),
      error: dbError,
    };
    return <AuthGateway status={status} />;
  }

  return (
    <AccountProvider initialOwner={owner} initialAccounts={accounts}>
      <JournalShell />
    </AccountProvider>
  );
}
