import { useEffect } from 'react';
import { resume, useStore } from './lib/store';
import { useTheme } from './lib/theme';
import { Onboarding } from './components/Onboarding';
import { Workbench } from './components/Workbench';

export function App() {
  const ready = useStore((s) => s.ready);
  const unlocked = useStore((s) => !!s.keys);
  useTheme();
  useEffect(() => { void resume(); }, []);
  if (!ready) return <div className="boot" aria-busy="true" />;
  return unlocked ? <Workbench /> : <Onboarding />;
}
