import { createContext, useContext, type JSX, type ReactNode } from 'react';
import type { AppServices } from './types';

const ServicesContext = createContext<AppServices | null>(null);

export interface ServicesProviderProps {
  readonly services: AppServices;
  readonly children: ReactNode;
}

/**
 * Provides `AppServices` to every screen inside `<App />` (`src/app/services/context.tsx`, B2w §2).
 */
export function ServicesProvider({ services, children }: ServicesProviderProps): JSX.Element {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

/**
 * Reads `AppServices` from the nearest `<ServicesProvider />`, throwing if called outside it (B2w §2).
 */
export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (services === null) {
    throw new Error('useServices() must be called inside <ServicesProvider>.');
  }
  return services;
}
