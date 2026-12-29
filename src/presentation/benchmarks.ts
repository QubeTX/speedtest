import { numberText, type labels } from './readings';

type Metric = (typeof labels)[number];

// Cloudflare Radar, U.S. Performance summary, observed 2026-12-29.
// Keep these rounded, population-weighted references together with their date.
// https://blog.cloudflare.com/introducing-radar-internet-quality-page/
// Use the two idle figures. No external requests during a test.
export const usBenchmark = {
  source: 'https://radar.cloudflare.com/quality/us#performance-summary',
  date: 'Dec 2026',
  values: { Download: 269, Upload: 81, Ping: 37, Jitter: 13 },
};

export function comparison(metric: Metric, value: number | null | undefined) {
  if (value == null || !Number.isFinite(value) || value < 0) return null;
  const reference = usBenchmark.values[metric];
  const delta = value - reference;
  if (metric === 'Download' || metric === 'Upload') {
    if (!value) return 'No data moved during the measured intervals.';
    const percent = (100 * Math.abs(delta)) / reference;
    if (percent < 0.5) return 'About the same as the U.S. benchmark.';
    if (delta < 0 && percent >= 99.5) return 'Less than 1% of the U.S. benchmark speed.';
    return (
      Math.round(percent).toLocaleString('en-US') +
      '% ' +
      (delta > 0 ? 'faster' : 'slower') +
      ' than the U.S. benchmark.'
    );
  }
  const difference = Math.abs(delta);
  if (difference < 0.5) return 'About the same as the U.S. benchmark.';
  const gap = numberText(Math.round(difference * 10) / 10) + ' ms';
  if (metric === 'Ping')
    return 'Replies took ' + gap + (delta < 0 ? ' less' : ' longer') + ' than the U.S. benchmark.';
  return 'About ' + gap + (delta < 0 ? ' below' : ' above') + ' the U.S. benchmark.';
}
