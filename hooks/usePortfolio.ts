'use client'

import { useState, useEffect, useCallback } from 'react'
import { useAuth } from './useAuth'
import { getUserBalance, saveUserBalance, UserBalance } from '@/lib/deposits'

export type CryptoSymbol = 'BTC' | 'ETH' | 'SOL' | 'USDT'
export type CryptoHoldings = Record<CryptoSymbol, number>

const DEFAULT_HOLDINGS: CryptoHoldings = { BTC: 0, ETH: 0, SOL: 0, USDT: 0 }

export const usePortfolio = () => {
  const { user } = useAuth()
  const [balance, setBalance]               = useState(0)
  const [cryptoHoldings, setCryptoHoldings] = useState<CryptoHoldings>(DEFAULT_HOLDINGS)
  const [transactions, setTransactions]     = useState<UserBalance['transactions']>([])
  const [loading, setLoading]               = useState(false)

  // Use email (lowercased) as the stable Firestore key — NOT user.id which is
  // a fragile timestamp-based string ('usr_XXXX') that can change between sessions.
  const userKey = user?.email?.toLowerCase() ?? null

  const loadFromFirestore = useCallback(async () => {
    if (!userKey) {
      setBalance(0)
      setCryptoHoldings(DEFAULT_HOLDINGS)
      setTransactions([])
      return
    }
    setLoading(true)
    try {
      const data = await getUserBalance(userKey)
      if (data) {
        setBalance(data.usdBalance ?? 0)
        setCryptoHoldings({ ...DEFAULT_HOLDINGS, ...(data.holdings ?? {}) } as CryptoHoldings)
        setTransactions(data.transactions ?? [])
      } else {
        setBalance(0)
        setCryptoHoldings(DEFAULT_HOLDINGS)
        setTransactions([])
      }
    } catch (e) {
      console.error('usePortfolio loadFromFirestore error:', e)
    } finally {
      setLoading(false)
    }
  }, [userKey])

  // Load on mount and whenever user changes
  useEffect(() => {
    loadFromFirestore()
  }, [loadFromFirestore])

  // Poll every 15 seconds to pick up admin confirmations from any device
  useEffect(() => {
    if (!userKey) return
    const interval = setInterval(loadFromFirestore, 15000)
    return () => clearInterval(interval)
  }, [userKey, loadFromFirestore])

  const getLatestBalance = async (): Promise<UserBalance> => {
    if (!userKey) throw new Error('Not logged in')
    const data = await getUserBalance(userKey)
    return data ?? {
      userId: userKey,
      usdBalance: 0,
      holdings: {},
      transactions: [],
      updatedAt: new Date().toISOString(),
    }
  }

  const depositCrypto = async (crypto: CryptoSymbol, cryptoAmount: number, usdValue: number) => {
    if (!userKey) return
    const current = await getLatestBalance()
    const newHoldings = { ...current.holdings }
    newHoldings[crypto] = (newHoldings[crypto] || 0) + cryptoAmount

    const newTx = {
      id: Date.now().toString(),
      type: 'deposit',
      amount: usdValue,
      crypto,
      cryptoAmount,
      date: new Date().toISOString(),
    }

    const updated: UserBalance = {
      ...current,
      userId: userKey,
      usdBalance: (current.usdBalance || 0) + usdValue,
      holdings: newHoldings,
      transactions: [newTx, ...(current.transactions || [])],
      updatedAt: new Date().toISOString(),
    }
    await saveUserBalance(updated)
    setBalance(updated.usdBalance)
    setCryptoHoldings({ ...DEFAULT_HOLDINGS, ...updated.holdings } as CryptoHoldings)
    setTransactions(updated.transactions)
  }

  const withdrawCrypto = async (crypto: CryptoSymbol, cryptoAmount: number, usdValue: number, toAddress: string) => {
    if (!userKey) return
    const current = await getLatestBalance()
    const currentAmount = current.holdings[crypto] || 0
    if (currentAmount < cryptoAmount) throw new Error(`Insufficient ${crypto} balance`)

    const newHoldings = { ...current.holdings }
    newHoldings[crypto] = Math.max(0, currentAmount - cryptoAmount)

    const newTx = {
      id: Date.now().toString(),
      type: 'withdrawal',
      amount: usdValue,
      crypto,
      cryptoAmount,
      toAddress,
      date: new Date().toISOString(),
    }

    const updated: UserBalance = {
      ...current,
      userId: userKey,
      usdBalance: Math.max(0, (current.usdBalance || 0) - usdValue),
      holdings: newHoldings,
      transactions: [newTx, ...(current.transactions || [])],
      updatedAt: new Date().toISOString(),
    }
    await saveUserBalance(updated)
    setBalance(updated.usdBalance)
    setCryptoHoldings({ ...DEFAULT_HOLDINGS, ...updated.holdings } as CryptoHoldings)
    setTransactions(updated.transactions)
  }

  const resetPortfolio = async () => {
    if (!userKey) return
    const empty: UserBalance = {
      userId: userKey,
      usdBalance: 0,
      holdings: {},
      transactions: [],
      updatedAt: new Date().toISOString(),
    }
    await saveUserBalance(empty)
    setBalance(0)
    setCryptoHoldings(DEFAULT_HOLDINGS)
    setTransactions([])
  }

  return {
    balance,
    cryptoHoldings,
    portfolioValue: balance,
    transactions,
    loading,
    depositCrypto,
    withdrawCrypto,
    resetPortfolio,
    reloadFromStorage: loadFromFirestore,
  }
}
