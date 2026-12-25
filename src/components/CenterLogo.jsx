import { Languages } from 'lucide-react';
import { useCenter } from '../lib/center';

/** The centre's logo (set in Settings) or the default icon */
export default function CenterLogo({ size = 'h-9 w-9', icon = 18, rounded = 'rounded-lg', fallback = 'bg-brand text-white shadow-sm shadow-brand/30' }) {
  const { logo } = useCenter();
  if (logo) return <img src={logo} alt="" className={size + ' shrink-0 bg-white object-contain ring-1 ring-line ' + rounded} />;
  return <div className={'flex shrink-0 items-center justify-center ' + size + ' ' + rounded + ' ' + fallback}><Languages size={icon} /></div>;
}
