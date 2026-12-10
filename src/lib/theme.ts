import { useEffect, useState } from 'react';
export type ThemePref = 'system' | 'light-plus' | 'dark-plus';
export const THEME_LABEL: Record<ThemePref, string> = { system: 'System', 'light-plus': 'Light+', 'dark-plus': 'Dark+' };

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(() => (localStorage.getItem('hn:theme') as ThemePref) || 'system');
  useEffect(() => {
    const root = document.documentElement;
    if (pref === 'system') delete root.dataset.theme; else root.dataset.theme = pref;
    localStorage.setItem('hn:theme', pref);
  }, [pref]);
  const cycle = () => setPref((p) => (p === 'system' ? 'light-plus' : p === 'light-plus' ? 'dark-plus' : 'system'));
  return { pref, setPref, cycle };
}
