import { Dashboard } from '@/components/dashboard';
import { Workspace } from '@/components/workspace';

export default function Home() {
  return (
    <main className="min-h-screen bg-slate-50">
      {process.env.NEXT_PUBLIC_WORKSPACE_MODE === 'true' ? <Workspace /> : <Dashboard />}
    </main>
  );
}
