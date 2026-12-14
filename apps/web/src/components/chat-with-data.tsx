'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { analyticsApi } from '@/lib/api';
import { answerDemoQuestion } from '@/lib/demo-chat';
import { Send, Loader2, Code, Table as TableIcon } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface Message {
  id: string;
  type: 'user' | 'assistant';
  content: string;
  sql?: string;
  results?: any[];
  error?: string;
}

const demoQuestions = [
  'How many invoices are overdue?',
  'What is the total spend on software?',
  'List the top 3 vendors by spend',
];

export function ChatWithData() {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === 'true') {
    return <DemoChat />;
  }

  return <LiveChat />;
}

function DemoChat() {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<{ question: string; answer: string }[]>([]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Chat with Your Data</CardTitle>
        <p className="text-sm text-muted-foreground">
          Ask about invoice counts, amounts, vendors, or payment statuses. Answers are calculated from the demo dataset.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div role="log" aria-label="Chat history" className="space-y-3">
          {messages.map(({ question, answer }, index) => (
            <div key={index} className="space-y-2">
              <p className="ml-auto w-fit rounded-lg bg-primary px-4 py-3 text-primary-foreground [overflow-wrap:anywhere]">
                {question}
              </p>
              <p className="w-fit whitespace-pre-line rounded-lg bg-muted px-4 py-3">{answer}</p>
            </div>
          ))}
        </div>
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const question = input.trim();
            if (!question) return;
            setMessages((previous) => [...previous, { question, answer: answerDemoQuestion(question) }]);
            setInput('');
          }}
        >
          <Input
            aria-label="Ask about invoices"
            placeholder="Type a question about invoices…"
            value={input}
            maxLength={240}
            onChange={(event) => setInput(event.target.value)}
          />
          <Button type="submit" disabled={!input.trim()}>Send</Button>
        </form>
        <div className="flex flex-wrap gap-2" aria-label="Example questions">
          {demoQuestions.map((question) => (
            <Button
              key={question}
              variant="outline"
              size="sm"
              className="h-auto whitespace-normal text-left"
              onClick={() => setInput(question)}
            >
              {question}
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function LiveChat() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      type: 'assistant',
      content:
        "Hi! I'm your AI analytics assistant. Ask me anything about your invoice data. For example:\n\n• What's the total spend in the last 90 days?\n• List top 5 vendors by spend\n• Show overdue invoices as of today\n• What's the average invoice value?",
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      type: 'user',
      content: input,
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setLoading(true);

    try {
      const response = await analyticsApi.chatWithData(input);

      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        type: 'assistant',
        content: response.error
          ? `I encountered an error: ${response.error}`
          : 'Here are the results for your query:',
        sql: response.sql,
        results: response.results,
        error: response.error,
      };

      setMessages((prev) => [...prev, assistantMessage]);
    } catch (error: any) {
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        type: 'assistant',
        content: 'Sorry, I encountered an error processing your request.',
        error: error.message,
      };

      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setLoading(false);
    }
  };

  const renderResults = (results: any[]) => {
    if (!results || results.length === 0) {
      return <div className="text-sm text-muted-foreground">No results found.</div>;
    }

    const columns = Object.keys(results[0]);

    return (
      <div className="border rounded-md overflow-auto max-h-96">
        <Table>
          <TableHeader>
            <TableRow>
              {columns.map((col) => (
                <TableHead key={col} className="font-semibold">
                  {col}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {results.map((row, idx) => (
              <TableRow key={idx}>
                {columns.map((col) => (
                  <TableCell key={col}>{formatCellValue(row[col])}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  };

  const formatCellValue = (value: any) => {
    if (value === null || value === undefined) return '-';
    if (typeof value === 'number') {
      return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
    }
    if (typeof value === 'string' && value.match(/^\d{4}-\d{2}-\d{2}/)) {
      return new Date(value).toLocaleDateString();
    }
    return String(value);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Chat with Your Data</CardTitle>
          <p className="text-sm text-muted-foreground">
            Ask questions in natural language and get instant insights from your invoice data.
          </p>
        </CardHeader>
        <CardContent>
          {/* Messages */}
          <div className="space-y-4 mb-4 max-h-[600px] overflow-y-auto">
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${message.type === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[80%] rounded-lg p-4 ${
                    message.type === 'user'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted'
                  }`}
                >
                  <div className="whitespace-pre-wrap">{message.content}</div>

                  {/* SQL Display */}
                  {message.sql && (
                    <div className="mt-3 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Code className="h-3 w-3" />
                        Generated SQL
                      </div>
                      <pre className="bg-gray-900 text-gray-100 p-3 rounded text-xs overflow-x-auto">
                        {message.sql}
                      </pre>
                    </div>
                  )}

                  {/* Results Display */}
                  {message.results && message.results.length > 0 && (
                    <div className="mt-3 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <TableIcon className="h-3 w-3" />
                        Results ({message.results.length} rows)
                      </div>
                      {renderResults(message.results)}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex justify-start">
                <div className="bg-muted rounded-lg p-4">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              </div>
            )}
          </div>

          {/* Input Form */}
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a question about your data..."
              disabled={loading}
              className="flex-1"
            />
            <Button type="submit" disabled={loading || !input.trim()}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>

          {/* Example Queries */}
          <div className="mt-4 space-y-2">
            <div className="text-xs font-semibold text-muted-foreground">Try asking:</div>
            <div className="flex flex-wrap gap-2">
              {[
                "What's the total spend in the last 90 days?",
                'List top 5 vendors by spend',
                'Show overdue invoices',
                'Average invoice value by category',
              ].map((example) => (
                <Button
                  key={example}
                  variant="outline"
                  size="sm"
                  onClick={() => setInput(example)}
                  disabled={loading}
                  className="text-xs"
                >
                  {example}
                </Button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
