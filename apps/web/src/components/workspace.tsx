'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight, BarChart3, Database, FileUp, MessageSquare, FileText } from 'lucide-react';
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

function WorkspaceChat({ sample }: { sample: boolean }) {
  const [input, setInput] = useState('');
  const [conversation, setConversation] = useState<{ question: string; reply: ChatReply }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true);
    setError('');
    try {
      const reply = await workspaceRequest<ChatReply>('/chat' + (sample ? '?dataset=sample' : ''), jsonRequest({ question }));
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
        <CardTitle>{sample ? 'Chat with the sample' : 'Chat with your data'}</CardTitle>
        <p className="text-sm text-muted-foreground">Ask about invoice counts, total amount, products, cities, or overdue invoices.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {!conversation.length && <div className="flex flex-wrap gap-2">
          {['What is the total amount?', 'What are the top products by amount?', 'Which cities have the highest amounts?'].map(question => (
            <Button key={question} type="button" variant="outline" size="sm" disabled={busy} onClick={() => send(question)}>{question}</Button>
          ))}
        </div>}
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
        <form className="flex gap-2" onSubmit={(event: FormEvent) => { event.preventDefault(); void send(input); }}>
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
  const [sample, setSample] = useState(false);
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
    : <p className="p-8">Opening Invoice Platform?</p>;

  const tabs = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'uploads', label: 'Upload Invoice', icon: FileUp },
    { id: 'chat', label: 'Chat with Data', icon: MessageSquare },
  ] as const;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-950">
      <header className="border-b border-slate-800 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-300 text-slate-950"><FileText className="h-5 w-5" aria-hidden /></span>
            <h1 className="text-xl font-semibold tracking-tight">Invoice Platform</h1>
          </div>
          <nav className="flex flex-wrap gap-1" aria-label="Workspace">
            {tabs.map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined}
                className={"flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium " + (tab === id ? "bg-slate-800 text-cyan-200" : "text-slate-300 hover:bg-slate-900 hover:text-white")}>
                <Icon className="h-4 w-4" aria-hidden />{label}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-8 sm:py-9">
        {tab !== "uploads" && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Database className="mr-1 h-4 w-4 text-slate-500" aria-hidden />
              <div role="group" aria-label="Data source" className="flex gap-1 rounded-lg bg-slate-100 p-1">
                <Button size="sm" variant={sample ? "ghost" : "default"} aria-pressed={!sample} onClick={() => setSample(false)}>My data</Button>
                <Button size="sm" variant={sample ? "default" : "ghost"} aria-pressed={sample} onClick={() => setSample(true)}>Sample data</Button>
              </div>
              {sample && <p className="px-1 text-sm text-slate-600">10,000 invoice rows</p>}
            </div>
            {sample && <a className="inline-flex items-center gap-1 text-sm font-medium text-slate-700 underline underline-offset-4" href="/api/workspace/sample.csv" download>Download sample CSV <ArrowUpRight className="h-4 w-4" aria-hidden /></a>}
          </div>
        )}
        {tab === "uploads" && <WorkspaceUploads onImport={(count) => { setImportedCount(count); setSample(false); setTab("dashboard"); }} />}
        {tab === "dashboard" && !sample && importedCount !== undefined && (
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3">
            <p role="status">{importedCount.toLocaleString()} invoice rows imported.</p>
            <Button size="sm" variant="outline" onClick={() => setTab("chat")}>Chat with Data</Button>
          </div>
        )}
        {tab === "dashboard" && <WorkspaceDashboard key={String(sample)} sample={sample} onSample={() => setSample(true)} onUpload={() => setTab("uploads")} />}
        {tab === "chat" && <WorkspaceChat key={String(sample)} sample={sample} />}
      </main>
    </div>
  );
}
