import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import type { GasSummary, GasTxRow, NetworkInfo, Page, TransferItem, TxItem, WalletAnalytics, WalletSummary } from '../../shared/types'
import { ApiError, apiGet } from '@/lib/api'

// Never retry a request that cannot succeed on retry (bad address, rate limit with explicit wait).
const retry = (count: number, err: unknown) => {
  if (err instanceof ApiError && (err.code === 'invalid_address' || err.code === 'bad_request' || err.code === 'rate_limited')) return false
  return count < 2
}

export function useNetwork() {
  return useQuery({
    queryKey: ['network'],
    queryFn: ({ signal }) => apiGet<NetworkInfo>('/network', signal),
    refetchInterval: 15_000,
    retry,
  })
}

export function useWalletSummary(address: string | undefined) {
  return useQuery({
    queryKey: ['wallet', address],
    queryFn: ({ signal }) => apiGet<WalletSummary>(`/wallet/${address}`, signal),
    enabled: Boolean(address),
    refetchInterval: 30_000,
    retry,
  })
}

export function useAnalytics(address: string | undefined) {
  return useQuery({
    queryKey: ['analytics', address],
    queryFn: ({ signal }) => apiGet<WalletAnalytics>(`/wallet/${address}/analytics`, signal),
    enabled: Boolean(address),
    staleTime: 45_000,
    retry,
  })
}

export function useTransactions(address: string | undefined) {
  return useInfiniteQuery({
    queryKey: ['transactions', address],
    queryFn: ({ pageParam, signal }) =>
      apiGet<Page<TxItem>>(`/wallet/${address}/transactions${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`, signal),
    initialPageParam: '',
    getNextPageParam: (last) => last.data.nextCursor ?? undefined,
    enabled: Boolean(address),
    retry,
  })
}

export function useTransfers(address: string | undefined) {
  return useInfiniteQuery({
    queryKey: ['transfers', address],
    queryFn: ({ pageParam, signal }) =>
      apiGet<Page<TransferItem>>(`/wallet/${address}/transfers${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`, signal),
    initialPageParam: '',
    getNextPageParam: (last) => last.data.nextCursor ?? undefined,
    enabled: Boolean(address),
    retry,
  })
}

/** Polls quickly while the backend is still scanning older history, then relaxes. */
export function useGasSummary(address: string | undefined) {
  return useQuery({
    queryKey: ['gas', address],
    queryFn: ({ signal }) => apiGet<GasSummary>(`/wallet/${address}/gas`, signal),
    enabled: Boolean(address),
    refetchInterval: (query) => {
      const state = query.state.data?.data.scan.state
      return state === 'scanning' || state === 'queued' ? 3_000 : 30_000
    },
    retry,
  })
}

/** `live` re-reads the loaded pages in place while a scan is still adding transactions. */
export function useGasRows(address: string | undefined, live: boolean) {
  return useInfiniteQuery({
    queryKey: ['gas-rows', address],
    queryFn: ({ pageParam, signal }) =>
      apiGet<Page<GasTxRow>>(`/wallet/${address}/gas/transactions${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`, signal),
    initialPageParam: '',
    getNextPageParam: (last) => last.data.nextCursor ?? undefined,
    enabled: Boolean(address),
    refetchInterval: live ? 6_000 : 60_000,
    retry,
  })
}
