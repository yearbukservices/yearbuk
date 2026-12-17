import { createContext, useContext, useState, useEffect } from 'react';
import { getUSDToNGNRate } from '@/lib/utils';

export type Currency = 'NGN';

interface CurrencyContextType {
  userCurrency: Currency;
  exchangeRate: number;
  setUserCurrency: (currency: Currency) => void;
  convertPrice: (baseAmount: number) => number;
  formatPrice: (amount: number, currency?: Currency) => string;
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined);

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [exchangeRate, setExchangeRate] = useState<number>(1650);

  useEffect(() => {
    let active = true;
    getUSDToNGNRate()
      .then(rate => {
        if (active && Number.isFinite(rate) && rate > 0) setExchangeRate(rate);
      })
      .catch(error => console.error('Unable to load NGN pricing rate:', error));
    return () => { active = false; };
  }, []);

  // Conversion is retained only for legacy prices stored in the old base currency.
  const convertPrice = (baseAmount: number): number => {
    const amount = typeof baseAmount === 'number' ? baseAmount : Number(baseAmount);
    return (Number.isFinite(amount) ? amount : 0) * exchangeRate;
  };

  const formatPrice = (amount: number): string => {
    const numericAmount = typeof amount === 'number' ? amount : Number(amount);
    return `₦${(Number.isFinite(numericAmount) ? numericAmount : 0).toLocaleString('en-NG', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const setUserCurrency = (_currency: Currency) => {
    // No-op retained for compatibility: NGN is the only supported display currency.
  };

  return (
    <CurrencyContext.Provider value={{ userCurrency: 'NGN', exchangeRate, setUserCurrency, convertPrice, formatPrice }}>
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const context = useContext(CurrencyContext);
  if (context === undefined) throw new Error('useCurrency must be used within a CurrencyProvider');
  return context;
}
