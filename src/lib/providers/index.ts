import { env } from '../env';
import { MockProvider } from './mock';
import { VisitorSignalsProvider } from './visitorsignals';
import type { IpCompanyProvider } from './types';

export function getProvider(): IpCompanyProvider {
  switch (env.provider) {
    case 'visitorsignals':
      return new VisitorSignalsProvider(env.visitorSignalsKey, env.costPerFoundUsd);
    case 'mock':
      return new MockProvider();
    default:
      throw new Error(`IP_PROVIDER sconosciuto: ${env.provider}`);
  }
}
