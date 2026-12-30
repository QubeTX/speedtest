import { useIsIOS } from '../../hooks/useIsIOS';

const APP_STORE_URL = 'https://apps.apple.com/us/app/speedqx/id6760538784';

export default function AppStoreBadge() {
  const isIOS = useIsIOS();
  if (!isIOS) return null;

  return (
    <section className="app-download line">
      <h3>SpeedQX app</h3>
      <a
        href={APP_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Download SpeedQX on the App Store"
      >
        <img src="/app-store-badge.svg" alt="Download on the App Store" height="40" />
      </a>
      <details>
        <summary>Trademark credits</summary>
        Apple and the Apple logo are trademarks of Apple Inc., registered in the U.S. and other countries.
        App Store is a service mark of Apple Inc.
      </details>
    </section>
  );
}
