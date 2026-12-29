import contract from '../services/measurement-contract-v5.json';
import guide from '../services/methodology-guide-v5.json';
import { formatV5Result } from '../services/result-v5-text';
import type { SpeedTestResult, TestProfile } from '../types/speedtest';

export { guide };
export const profiles = contract.profiles;
export const estimate = (profile: TestProfile) =>
  guide.version.includes('6.')
    ? profile === 'fast'
      ? '40–60 sec'
      : '2–4 min'
    : 'Up to ' + profiles[profile].capMs / 1000 + ' sec';
export const report = (result: SpeedTestResult) => formatV5Result(result);
