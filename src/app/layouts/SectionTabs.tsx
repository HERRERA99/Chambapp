import { NavLink } from 'react-router-dom';
import type { NavigationTab } from '../navigation';
import { tx } from '../../i18n/tx';

export function SectionTabs({ label, tabs }: { label: string; tabs: readonly NavigationTab[] }) {
  return (
    <nav className="section-tabs" aria-label={tx('Pestañas de {{0}}', { 0: label })}>
      {tabs.map(({ to, label }) => (
        <NavLink key={to} to={to} className="section-tabs__link">
          {tx(label)}
        </NavLink>
      ))}
    </nav>
  );
}
