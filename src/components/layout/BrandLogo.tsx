import Icon from '../ui/Icon';

export default function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <a className={`brand ${compact ? 'brand--compact' : ''}`} href="/" aria-label="Nautanki League home">
      <span className="brand-mark"><Icon name="sparkles" size={18} /></span>
      <span>Nautanki <span>League</span></span>
    </a>
  );
}
