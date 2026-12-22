import { collection } from '@/data/db';
import type { Nonconformity } from './model';

export const nonconformities = collection<Nonconformity>('dev.nonconformities');
