'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  AccountContext,
  AccountJournalResponse,
  AccountSummary,
  ImportBatchRecord,
  OwnerProfile,
  TradeRecord,
} from '@/lib/types';

const STORAGE_KEY = 'jay-journal:selected-account';

interface AccountState {
  owner: OwnerProfile | null;
  accounts: AccountSummary[];
  account: AccountContext | null;
  trades: TradeRecord[];
  batches: ImportBatchRecord[];
  loading: boolean;
  error: string;
  selectedAccountId: string | null;
  selectAccount: (accountId: string) => void;
  refreshAccounts: () => Promise<AccountSummary[]>;
  refresh: () => Promise<void>;
  setOwner: (owner: OwnerProfile | null) => void;
  reset: () => void;
}

const AccountContextStore = createContext<AccountState | null>(null);

export function AccountProvider({
  initialOwner,
  initialAccounts,
  children,
}: {
  initialOwner: OwnerProfile | null;
  initialAccounts: AccountSummary[];
  children: React.ReactNode;
}) {
  const [owner, setOwnerState] = useState<OwnerProfile | null>(initialOwner);
  const [accounts, setAccounts] = useState<AccountSummary[]>(initialAccounts);
  const [account, setAccount] = useState<AccountContext | null>(null);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [batches, setBatches] = useState<ImportBatchRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(initialOwner !== null);
  const [error, setError] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return initialAccounts[0]?.id ?? null;
    return window.localStorage.getItem(STORAGE_KEY);
  });
  const requestSeq = useRef(0);

  // Resolve the selected account against the accounts the server actually has.
  const resolvedAccountId = useMemo(() => {
    if (!accounts.length) return null;
    if (selectedAccountId && accounts.some((a) => a.id === selectedAccountId)) {
      return selectedAccountId;
    }
    return accounts[0].id;
  }, [accounts, selectedAccountId]);

  const refreshAccounts = useCallback(async () => {
    const res = await fetch('/api/accounts', { cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json()) as { accounts: AccountSummary[] };
    setAccounts(data.accounts || []);
    return data.accounts || [];
  }, []);

  const loadAccount = useCallback(async (accountId: string) => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/trades?accountId=${encodeURIComponent(accountId)}`,
        { cache: 'no-store' }
      );
      if (seq !== requestSeq.current) return;
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || 'Could not load this account.');
        setTrades([]);
        setBatches([]);
        return;
      }
      const data = (await res.json()) as AccountJournalResponse;
      if (seq !== requestSeq.current) return;
      setAccount(data.account);
      setOwnerState(data.owner);
      setAccounts(data.accounts || []);
      setTrades(data.trades || []);
      setBatches(data.batches || []);
    } catch {
      if (seq === requestSeq.current) {
        setError('Network error while loading this account.');
      }
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!resolvedAccountId) return;
    await loadAccount(resolvedAccountId);
    await refreshAccounts();
  }, [resolvedAccountId, loadAccount, refreshAccounts]);

  const selectAccount = useCallback(
    (accountId: string) => {
      if (accountId === resolvedAccountId && !error) return;
      setSelectedAccountId(accountId);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY, accountId);
      }
      // Clear immediately so the previous account's data is never shown under
      // the newly selected account's header.
      setTrades([]);
      setBatches([]);
      setAccount(null);
    },
    [resolvedAccountId, error]
  );

  useEffect(() => {
    if (!owner) {
      setLoading(false);
      return;
    }
    if (resolvedAccountId) void loadAccount(resolvedAccountId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner?.id, resolvedAccountId]);

  useEffect(() => {
    if (resolvedAccountId && typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, resolvedAccountId);
    }
  }, [resolvedAccountId]);

  const reset = useCallback(() => {
    requestSeq.current++;
    setOwnerState(null);
    setAccounts([]);
    setAccount(null);
    setTrades([]);
    setBatches([]);
    setError('');
    setSelectedAccountId(null);
    if (typeof window !== 'undefined') window.localStorage.removeItem(STORAGE_KEY);
  }, []);

  const value: AccountState = {
    owner,
    accounts,
    account,
    trades,
    batches,
    loading,
    error,
    selectedAccountId: resolvedAccountId,
    selectAccount,
    refreshAccounts,
    refresh,
    setOwner: setOwnerState,
    reset,
  };

  return <AccountContextStore.Provider value={value}>{children}</AccountContextStore.Provider>;
}

export function useJournal(): AccountState {
  const ctx = useContext(AccountContextStore);
  if (!ctx) throw new Error('useJournal must be used inside AccountProvider.');
  return ctx;
}
