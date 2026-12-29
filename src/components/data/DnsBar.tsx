import { useState, type CSSProperties } from 'react';
import type { TestPhase, DnsCheckResult } from '../../types/speedtest';
import { colors, borders, typography, fontWeights } from '../../theme/tokens';
import { useIsWide } from '../../hooks/useResponsive';
import Tooltip from '../ui/Tooltip';

interface DnsBarProps {
  dnsCheck: DnsCheckResult | null;
  phase: TestPhase;
}

const TOTAL_DOMAINS = 12;

export default function DnsBar({ dnsCheck, phase }: DnsBarProps) {
  const [showDetail, setShowDetail] = useState(false);
  const isWide = useIsWide();
  const isMobile = !isWide;

  const isIdle = phase === 'idle';

  // Don't render when idle and no data
  if (isIdle && !dnsCheck) return null;
  // Don't render at all in idle state (reset clears dnsCheck)
  if (isIdle) return null;

  const probes = dnsCheck?.probes ?? [];
  const passedCount = probes.filter(p => p.status === 'pass').length;
  const probesDone = probes.length;
  const isScanning = probesDone < TOTAL_DOMAINS && phase !== 'complete' && phase !== 'error';

  const dotSize = isMobile ? 6 : 8;
  const fontSize = isMobile ? '0.55rem' : '0.65rem';

  // Build summary text
  let summaryText = 'SCANNING...';
  if (probesDone > 0 && !isScanning) {
    summaryText = `${passedCount}/${probesDone} REACHABLE`;
    if (dnsCheck?.avgTotalMs !== null && dnsCheck?.avgTotalMs !== undefined) {
      summaryText += ` \u2022 ${dnsCheck.avgTotalMs}ms`;
    }
  } else if (probesDone > 0) {
    summaryText = `${probesDone}/${TOTAL_DOMAINS} CHECKED...`;
  }

  const barStyle: CSSProperties = {
    flex: 'none',
    borderTop: borders.stroke,
    padding: isWide ? '0.6rem 3rem' : '0.5rem 1.5rem',
    display: 'flex',
    alignItems: 'center',
    gap: isMobile ? '0.5rem' : '0.75rem',
    cursor: probesDone > 0 ? 'pointer' : 'default',
    transition: 'background-color 0.2s ease',
    position: 'relative',
  };

  const dotsContainerStyle: CSSProperties = {
    display: 'flex',
    gap: isMobile ? '3px' : '4px',
    alignItems: 'center',
  };

  const labelStyle: CSSProperties = {
    ...typography.metaLabel,
    fontSize,
    flex: 'none',
  };

  const summaryStyle: CSSProperties = {
    fontSize,
    fontWeight: fontWeights.medium,
    letterSpacing: '0.05em',
    color: colors.ink,
    opacity: 0.7,
    fontVariantNumeric: 'tabular-nums',
  };

  // Build dots
  const dots = [];
  for (let i = 0; i < TOTAL_DOMAINS; i++) {
    const probe = probes[i];
    let dotColor = 'rgba(0,0,0,0.12)'; // empty/pending
    if (probe) {
      dotColor = probe.status === 'pass' ? '#22c55e' : colors.error;
    }
    const isPulsing = !probe && isScanning;

    dots.push(
      <div
        key={i}
        style={{
          width: dotSize,
          height: dotSize,
          borderRadius: '50%',
          backgroundColor: dotColor,
          transition: 'background-color 0.3s ease',
          animation: isPulsing ? 'pulse-scale 1.5s ease infinite' : undefined,
        }}
      />,
    );
  }

  // Detail overlay
  const detailOverlay = showDetail && probesDone > 0 ? (
    <div
      onClick={(e) => { e.stopPropagation(); setShowDetail(false); }}
      style={{
        position: 'absolute',
        bottom: '100%',
        left: 0,
        right: 0,
        backgroundColor: 'rgba(253, 251, 245, 0.97)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        borderTop: borders.stroke,
        padding: isWide ? '1rem 3rem' : '0.75rem 1.5rem',
        zIndex: 20,
        animation: 'fade-in 0.2s ease',
        boxShadow: '0 -8px 24px rgba(0,0,0,0.08)',
      }}
    >
      <div style={{
        ...typography.metaLabel,
        fontSize: isMobile ? '0.5rem' : '0.55rem',
        marginBottom: '0.5rem',
        opacity: 0.5,
      }}>
        CONNECTIVITY DIAGNOSTICS
      </div>

      {/* Column headers */}
      {!isMobile && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: '16px 1fr 55px 50px 45px 50px 50px',
          gap: '0.3rem',
          fontSize: '0.5rem',
          fontWeight: fontWeights.bold,
          letterSpacing: '0.1em',
          opacity: 0.35,
          marginBottom: '0.3rem',
          paddingBottom: '0.2rem',
          borderBottom: '1px solid rgba(0,0,0,0.06)',
        }}>
          <span />
          <span>DOMAIN</span>
          <span style={{ textAlign: 'right' }}>TOTAL</span>
          <Tooltip tooltipKey="dns" value={dnsCheck?.avgDnsMs ?? undefined} style={{ textAlign: 'right', display: 'block' }}><span>DNS</span></Tooltip>
          <Tooltip tooltipKey="tcp" value={dnsCheck?.avgTcpMs ?? undefined} style={{ textAlign: 'right', display: 'block' }}><span>TCP</span></Tooltip>
          <Tooltip tooltipKey="tls" value={dnsCheck?.avgTlsMs ?? undefined} style={{ textAlign: 'right', display: 'block' }}><span>TLS</span></Tooltip>
          <Tooltip tooltipKey="ttfb" value={dnsCheck?.avgTtfbMs ?? undefined} style={{ textAlign: 'right', display: 'block' }}><span>TTFB</span></Tooltip>
        </div>
      )}

      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: isMobile ? '0.15rem' : '0.2rem',
      }}>
        {probes.map((probe) => (
          isMobile ? (
            <div
              key={probe.domain}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontSize: '0.6rem',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <div style={{
                width: 5, height: 5, borderRadius: '50%',
                backgroundColor: probe.status === 'pass' ? '#22c55e' : colors.error,
                flexShrink: 0,
              }} />
              <span style={{ letterSpacing: '0.05em', fontWeight: fontWeights.medium, flex: 1 }}>
                {probe.domain}
              </span>
              <span style={{
                opacity: 0.6, fontWeight: fontWeights.medium,
                color: probe.status === 'fail' ? colors.error : colors.ink,
              }}>
                {probe.status === 'pass' ? `${probe.totalMs}ms` : 'FAIL'}
              </span>
            </div>
          ) : (
            <div
              key={probe.domain}
              style={{
                display: 'grid',
                gridTemplateColumns: '16px 1fr 55px 50px 45px 50px 50px',
                gap: '0.3rem',
                alignItems: 'center',
                fontSize: '0.65rem',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <div style={{
                width: 5, height: 5, borderRadius: '50%',
                backgroundColor: probe.status === 'pass' ? '#22c55e' : colors.error,
              }} />
              <span style={{ letterSpacing: '0.05em', fontWeight: fontWeights.medium }}>
                {probe.domain}
              </span>
              <span style={{ textAlign: 'right', opacity: 0.6, fontWeight: fontWeights.medium, color: probe.status === 'fail' ? colors.error : colors.ink }}>
                {probe.status === 'pass' ? `${probe.totalMs}ms` : 'FAIL'}
              </span>
              <span style={{ textAlign: 'right', opacity: 0.4 }}>
                {probe.dnsMs !== null ? `${probe.dnsMs}` : '-'}
              </span>
              <span style={{ textAlign: 'right', opacity: 0.4 }}>
                {probe.tcpMs !== null ? `${probe.tcpMs}` : '-'}
              </span>
              <span style={{ textAlign: 'right', opacity: 0.4 }}>
                {probe.tlsMs !== null ? `${probe.tlsMs}` : '-'}
              </span>
              <span style={{ textAlign: 'right', opacity: 0.4 }}>
                {probe.ttfbMs !== null ? `${probe.ttfbMs}` : '-'}
              </span>
            </div>
          )
        ))}
      </div>

      {dnsCheck && (
        <div style={{
          marginTop: '0.5rem',
          paddingTop: '0.4rem',
          borderTop: '1px solid rgba(0,0,0,0.08)',
          fontSize: isMobile ? '0.5rem' : '0.55rem',
          fontWeight: fontWeights.semibold,
          letterSpacing: '0.1em',
          opacity: 0.5,
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.5rem',
        }}>
          <span>{passedCount}/{probes.length} PASSED</span>
          {dnsCheck.avgTotalMs !== null && <span>{'\u2022'} AVG {dnsCheck.avgTotalMs}ms</span>}
          {dnsCheck.avgDnsMs !== null && <span>{'\u2022'} DNS {dnsCheck.avgDnsMs}ms</span>}
          {dnsCheck.avgTcpMs !== null && <span>{'\u2022'} TCP {dnsCheck.avgTcpMs}ms</span>}
          {dnsCheck.avgTlsMs !== null && <span>{'\u2022'} TLS {dnsCheck.avgTlsMs}ms</span>}
          {dnsCheck.avgTtfbMs !== null && <span>{'\u2022'} TTFB {dnsCheck.avgTtfbMs}ms</span>}
        </div>
      )}
    </div>
  ) : null;

  const interactive = probesDone > 0;

  return (
    <div
      style={barStyle}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-expanded={interactive ? showDetail : undefined}
      aria-label={
        interactive
          ? `DNS diagnostics — ${summaryText}. Activate to ${showDetail ? 'collapse' : 'expand'} the per-domain breakdown.`
          : undefined
      }
      onClick={() => interactive && setShowDetail(prev => !prev)}
      onKeyDown={(e) => {
        if (!interactive) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setShowDetail(prev => !prev);
        } else if (e.key === 'Escape' && showDetail) {
          e.preventDefault();
          setShowDetail(false);
        }
      }}
      onMouseEnter={(e) => {
        if (interactive) e.currentTarget.style.backgroundColor = 'rgba(253, 251, 245,0.5)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = 'transparent';
      }}
    >
      {detailOverlay}
      <span style={labelStyle}>DNS</span>
      <div style={dotsContainerStyle}>{dots}</div>
      <span style={summaryStyle}>{summaryText}</span>
    </div>
  );
}
