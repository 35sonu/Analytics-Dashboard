'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { BarChart3, FileUp, MessageSquare } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { WorkspaceUploads } from './workspace-uploads';
import { WorkspaceDashboard } from './workspace-dashboard';
import { jsonRequest, workspaceRequest, openWorkspace, type InvoiceRow } from '@/lib/workspace';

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
        <p className="text-sm text-muted-foreground">Ask about invoice counts, total amount, products, cities, or overdue invoices.</p>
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
                        <li key={index}>{row.invoiceNo} · {row.vendor} · {row.invoiceDate.slice(0, 10)} · {row.currency === 'XXX' ? row.total : row.currency + ' ' + row.total}</li>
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
          <Input aria-label="Ask about invoices" placeholder="How many invoice rows are there?" value={input} maxLength={300}
            onChange={(event) => setInput(event.target.value)} disabled={busy} />
          <Button type="submit" disabled={busy || !input.trim()}>{busy ? 'Searching…' : 'Send'}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function Workspace() {
  const [tab, setTab] = useState<'dashboard' | 'uploads' | 'chat'>('dashboard');
  const [importedCount, setImportedCount] = useState<number>();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    openWorkspace().then(() => {
      if (active) setReady(true);
    }).catch((error: Error) => {
      if (active) setError(error.message);
    });
    return () => { active = false; };
  }, []);

  if (!ready) return error
    ? <p role="alert" className="p-8">{error} Reload the page to retry.</p>
    : <p className="p-8">Opening workspace?</p>;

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

        </div>
        <nav className="space-y-2 p-4" aria-label="Workspace">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}
              className={'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 ' + (tab === id ? 'bg-purple-700' : 'hover:bg-purple-700/50')}>
              <Icon className="h-5 w-5" />{label}
            </button>
          ))}

        </nav>
      </aside>
      <section className="min-w-0 flex-1 p-4 md:p-8">
        {tab === 'uploads' && <WorkspaceUploads onImport={(count) => { setImportedCount(count); setTab('dashboard'); }} />}
        {tab === 'dashboard' && importedCount !== undefined && (
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <p role="status">{importedCount.toLocaleString()} invoice rows imported.</p>
            <Button variant="outline" onClick={() => setTab('chat')}>Chat with Data</Button>
          </div>
        )}
        {tab === 'dashboard' && <WorkspaceDashboard onUpload={() => setTab('uploads')} />}
        {tab === 'chat' && <WorkspaceChat />}
      </section>
    </div>
  );
}
