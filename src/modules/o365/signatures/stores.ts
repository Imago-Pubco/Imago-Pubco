import { collection } from '@/data/db';
import type { SigRule, SigSettings, SigTemplate } from './types';

export const sigTemplates = collection<SigTemplate>('o365.sigTemplates');
export const sigRules = collection<SigRule>('o365.sigRules');
export const sigSettings = collection<SigSettings>('o365.sigSettings');
