import { USE_V6 } from '../services/provider-factory';
import contract5 from '../services/measurement-contract-v5.json';
import guide5 from '../services/methodology-guide-v5.json';
import { formatV5Result } from '../services/result-v5-text';
import contract6 from '../services/v6/contract.json';
import guide6 from '../services/v6/guide.json';
import { formatV6Result } from '../services/v6/report';
import type { SpeedTestResult, TestProfile } from '../types/speedtest';

export const guide = USE_V6 ? guide6 : guide5;
export const profiles = USE_V6 ? contract6.profiles : contract5.profiles;
export const estimate = (profile: TestProfile) =>
  USE_V6
    ? profile === 'fast'
      ? '40–60 sec'
      : '2–4 min'
    : 'Up to ' + profiles[profile].capMs / 1000 + ' sec';

// Reports follow the recorded method, even if the active engine has changed.
export const report = (result: SpeedTestResult) =>
  result.v6 ? formatV6Result(result) : formatV5Result(result);
