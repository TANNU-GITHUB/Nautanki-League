export default function BrandLogo({ compact = false, className = '' }: { compact?: boolean; className?: string }) {
  return (
    <a className={`brand ${compact ? 'brand--compact' : ''} ${className}`.trim()} href="/" aria-label="Nautanki League home">
      <span className="brand-mark brand-mark--logo">
        <img className="brand-logo-img" src="/assets/nautanki-logo.png" alt="" />
      </span>
      <span>Nautanki <span>League</span></span>
    </a>
  );
}
