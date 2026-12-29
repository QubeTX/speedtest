import type { SpeedTestResult } from '../../types/speedtest';
import { diagnosticJson } from '../result-v5-text';
import { reportNumber } from '../report-number';
import currentContract from './contract.json';
import currentGuide from './guide.json';
import contract60 from './archive/contract-6.0.json';
import guide60 from './archive/guide-6.0.json';
import contract61 from './archive/contract-6.1.json';
import guide61 from './archive/guide-6.1.json';

export const rate = (v: number | null) => (v === null ? 'Unavailable' : reportNumber(v, 2) + ' Mbps');
export const ms = (v: number | null) => (v === null ? 'Unavailable' : reportNumber(v, 2) + ' ms');
export function formatV6Result(result: SpeedTestResult) {
  const r = result.v6!;
  const [contract, guide] =
    result.methodologyVersion === '6.0'
      ? [contract60, guide60]
      : result.methodologyVersion === '6.1'
        ? [contract61, guide61]
        : [currentContract, currentGuide];
  const headline = (metric: typeof r.download) =>
    rate(metric.sustainedMbps) + (metric.qualification === 'provisional' ? ' (provisional)' : '');
  const lines = [
    'SpeedQX · method ' + contract.version + ' · ' + (result.providerSet === 'fast' ? 'Quick' : 'Deep'),
    'Outcome ' + r.stopReason,
    'Download ' + headline(r.download),
    'Upload ' + headline(r.upload),
    'Ping ' + ms(r.latency.ping),
    'Jitter ' + ms(r.latency.jitter),
    '',
    'Advanced',
  ];
  for (const d of ['download', 'upload'] as const) {
    const m = r[d];
    lines.push(
      d +
        ' repeatable ' +
        (m.ceilingMbps === null
          ? m.sustainedMbps === null
            ? 'No usable base pass'
            : 'Unconfirmed (requires two positive passes on one route within ' +
              contract.tolerance * 100 +
              '%)'
          : rate(m.ceilingMbps) + (m.fastest ? ' via ' + m.fastest.network : '')),
      d + ' loaded ' + ms(r.latency[d].ms) + ' · change ' + ms(r.latency[d].delta),
    );
    for (const c of m.contributors) {
      lines.push(c.network + ' · ' + rate(c.mbps) + ' · ' + (100 * c.weight).toFixed(1) + '%');
      if (c.medianOf) lines.push('  Median of ' + c.medianOf.map(rate).join(' / '));
    }
  }
  lines.push(
    'HTTP requests failed ' + r.latency.failures + '/' + r.latency.attempts + ' · packet loss unavailable',
    ...(result.warnings ?? []),
    diagnosticJson({
      version: contract.version,
      profile: result.providerSet,
      timestamp: result.timestamp,
      record: r,
      contract,
      guide,
    }),
  );
  return lines.join('\n');
}
