'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { BarChart3, FileUp, MessageSquare } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { WorkspaceUploads } from './workspace-uploads';
import { WorkspaceDashboard } from './workspace-dashboard';
import { jsonRequest, workspaceRequest, WorkspaceError, type InvoiceRow } from '@/lib/workspace';

interface ChatReply {
  answer: string;
  totalMatches?: number;
  evidence: Pick<InvoiceRow, 'invoiceNo' | 'vendor' | 'currency' | 'total' | 'invoiceDate'>[];
}

function WorkspaceChat() {
  const [input, setInput] = useState('');
  const [conversation, setConversation] = useState<{ question: string; reply: ChatReply }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send(event: FormEvent) {
    event.preventDefault();
    const question = input.trim();
    if (!question || busy) return;
    setBusy(true);
    setError('');
    try {
      const reply = await workspaceRequest<ChatReply>('/chat', jsonRequest({ question }));
      setConversation((messages) => [...messages, { question, reply }]);
      setInput('');
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Chat with Data</CardTitle>
        <p className="text-sm text-muted-foreground">Ask about overdue invoices, invoice counts, vendor spend, or the last quarter. Include the vendor name for vendor-specific questions.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div role="log" aria-label="Chat history" className="space-y-4">
          {conversation.map(({ question, reply }, index) => (
            <div key={index} className="space-y-2">
              <p className="ml-auto w-fit break-all rounded-lg bg-primary p-3 text-primary-foreground">{question}</p>
              <div className="space-y-2 rounded-lg bg-muted p-3">
                <p className="whitespace-pre-line">{reply.answer}</p>
                {reply.evidence.length > 0 && (
                  <div>
                    <p className="text-sm font-medium">Showing {reply.evidence.length} of {reply.totalMatches} matching invoices</p>
                    <ul className="list-disc pl-5 text-sm">
                      {reply.evidence.map((row, index) => (
                        <li key={index}>{row.invoiceNo} · {row.vendor} · {row.invoiceDate.slice(0, 10)} · {row.currency} {row.total}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <form className="flex gap-2" onSubmit={send}>
          <Input aria-label="Ask about invoices" placeholder="Which invoices are overdue?" value={input} maxLength={300}
            onChange={(event) => setInput(event.target.value)} disabled={busy} />
          <Button type="submit" disabled={busy || !input.trim()}>{busy ? 'Searching…' : 'Send'}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function Workspace() {
  const [user, setUser] = useState<{ email: string } | null | undefined>(undefined);
  const [tab, setTab] = useState<'dashboard' | 'uploads' | 'chat'>('dashboard');
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const expire = () => { setUser(null); setTab('dashboard'); };
    window.addEventListener('invoice-session-expired', expire);
    workspaceRequest<{ email: string }>('/session').then(setUser).catch((error) => {
      if (!(error instanceof WorkspaceError) || error.status !== 401) setError(error.message);
      setUser(null);
    });
    return () => window.removeEventListener('invoice-session-expired', expire);
  }, []);

  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { email, password } = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      setUser(await workspaceRequest(register ? '/register' : '/login', jsonRequest({ email, password })));
      setRegister(false);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      await workspaceRequest('/logout', { method: 'POST' });
      setUser(null);
      setTab('dashboard');
      setError('');
    } catch (error) {
      setError((error as Error).message);
    }
  }

  if (user === undefined) return <p className="p-8">Opening workspace…</p>;
  if (!user) return (
    <div className="mx-auto max-w-md p-6 pt-16">
      <Card>
        <CardHeader><CardTitle>{register ? 'Create an account' : 'Sign in to Invoice Analytics'}</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={authenticate} className="space-y-4">
            <label className="block space-y-1">Email<Input name="email" type="email" autoComplete="email" required /></label>
            <label className="block space-y-1">Password<Input name="password" type="password" minLength={12} maxLength={128}
              autoComplete={register ? 'new-password' : 'current-password'} required /></label>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <Button type="submit" disabled={busy}>{register ? 'Create account' : 'Sign in'}</Button>
            <Button type="button" variant="ghost" onClick={() => { setRegister(!register); setError(''); }}>
              {register ? 'Back to sign in' : 'Create an account'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );

  const tabs = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'uploads', label: 'Upload Invoice', icon: FileUp },
    { id: 'chat', label: 'Chat with Data', icon: MessageSquare },
  ] as const;

  return (
    <div className="min-h-screen bg-gray-50 md:flex">
      <aside className="w-full bg-gradient-to-b from-purple-600 to-indigo-900 text-white md:w-64 md:shrink-0">
        <div className="border-b border-purple-500 p-6">
          <h1 className="text-lg font-bold">Buchhaltung</h1>
          <p className="break-all text-sm text-purple-100">{user.email}</p>
        </div>
        <nav className="space-y-2 p-4" aria-label="Workspace">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}
              className={'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 ' + (tab === id ? 'bg-purple-700' : 'hover:bg-purple-700/50')}>
              <Icon className="h-5 w-5" />{label}
            </button>
          ))}
          <button onClick={logout} className="rounded-lg px-3 py-2 text-sm underline">Sign out</button>
        </nav>
      </aside>
      <section className="min-w-0 flex-1 p-4 md:p-8">
        {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
        {tab === 'uploads' && <WorkspaceUploads />}
        {tab === 'dashboard' && <WorkspaceDashboard onUpload={() => setTab('uploads')} />}
        {tab === 'chat' && <WorkspaceChat />}
      </section>
    </div>
  );
}
