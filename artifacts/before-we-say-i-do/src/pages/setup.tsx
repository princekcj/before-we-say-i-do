import { useState } from 'react';
import { useLocation } from 'wouter';
import { motion, AnimatePresence } from 'framer-motion';
import { useEnsureSession } from '@workspace/api-client-react';
import { useLocalSession } from '@/hooks/use-local-session';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { Copy, Check, Share2, ArrowRight } from 'lucide-react';

type ShareStep = {
  sessionId: string;
  partner1Name: string;
  partner2Name: string;
};

function buildShareUrl(sessionId: string) {
  const path = `/session/${sessionId}`;

  if (typeof window === 'undefined') {
    return path;
  }

  try {
    return new URL(path, window.location.href).href;
  } catch {
    return `${window.location.origin}${path}`;
  }
}

function createClientSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (char) =>
    (
      Number(char) ^
      (Math.random() * 16) >> (Number(char) / 4)
    ).toString(16),
  );
}

function assertPersistedSession(
  value: unknown,
  expected: ShareStep,
): void {
  if (!value || typeof value !== 'object') {
    throw new Error('The server did not return session details. Please try again.');
  }

  const session = value as Partial<ShareStep>;

  if (session.sessionId) {
    // ShareStep-shaped values are already normalized by this helper's caller.
    return;
  }

  const apiSession = value as {
    id?: unknown;
    partner1Name?: unknown;
    partner2Name?: unknown;
  };

  if (
    apiSession.id !== expected.sessionId ||
    apiSession.partner1Name !== expected.partner1Name ||
    apiSession.partner2Name !== expected.partner2Name
  ) {
    throw new Error('The session was not confirmed by the database. Please try again.');
  }
}

type CreateSessionDebugError = {
  message?: string;
  method?: string;
  url?: string;
  status?: number;
  statusText?: string;
  headers?: Headers;
  rawBody?: string;
  data?: unknown;
};

function readHeader(headers: Headers | undefined, key: string) {
  return headers?.get(key) ?? undefined;
}

function logCreateSessionFailure(error: unknown) {
  const err = error as CreateSessionDebugError;

  console.error('[create-session] PUT /api/sessions failed', {
    message: err?.message,
    method: err?.method,
    url: err?.url,
    status: err?.status,
    statusText: err?.statusText,
    contentType: readHeader(err?.headers, 'content-type'),
    responseBody: err?.rawBody ?? err?.data,
  });
}

async function retry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 350 * attempt));
      }
    }
  }

  throw lastError;
}

export default function Setup() {
  const [, setLocation] = useLocation();
  const { saveSession } = useLocalSession();
  const ensureSessionMutation = useEnsureSession();
  const { toast } = useToast();

  const [partner1, setPartner1] = useState('');
  const [partner2, setPartner2] = useState('');
  const [shareStep, setShareStep] = useState<ShareStep | null>(null);
  const [copied, setCopied] = useState(false);

  const shareUrl = shareStep?.sessionId ? buildShareUrl(shareStep.sessionId) : '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partner1.trim() || !partner2.trim()) {
      toast({ title: "Names required", description: "Please enter both names to continue.", variant: "destructive" });
      return;
    }
    try {
      const clientSessionId = createClientSessionId();
      const trimmedPartner1 = partner1.trim();
      const trimmedPartner2 = partner2.trim();
      const expectedSession = {
        sessionId: clientSessionId,
        partner1Name: trimmedPartner1,
        partner2Name: trimmedPartner2,
      };
      const session = await retry(() => ensureSessionMutation.mutateAsync({
        id: clientSessionId,
        data: { id: clientSessionId, partner1Name: trimmedPartner1, partner2Name: trimmedPartner2 },
      }));

      assertPersistedSession(session, expectedSession);

      saveSession(clientSessionId);
      setShareStep(expectedSession);
    } catch (err: unknown) {
      logCreateSessionFailure(err);
      const message = err instanceof Error ? err.message : "Please check your connection and try again.";
      toast({ title: "Failed to create session", description: message, variant: "destructive" });
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleNativeShare = async () => {
    if (!shareUrl) return;
    try {
      await navigator.share({ title: 'Before We Say I Do', url: shareUrl });
    } catch {
      handleCopy();
    }
  };

  const handleStartAsPartner1 = () => {
    if (!shareStep?.sessionId) return;
    localStorage.setItem(`bwsid_role_${shareStep.sessionId}`, 'partner1');
    setLocation(`/session/${shareStep.sessionId}`);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-background">
      <AnimatePresence mode="wait">

        {!shareStep ? (
          <motion.div
            key="names"
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -20 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="w-full max-w-lg"
          >
            <Card className="border-primary/20 shadow-2xl shadow-primary/5">
              <CardHeader className="text-center pb-2">
                <span className="text-primary font-semibold tracking-widest text-xs uppercase mb-2 block">Welcome</span>
                <CardTitle className="text-4xl">Who is joining?</CardTitle>
                <CardDescription className="text-lg mt-4">
                  Enter your names to personalize your journey together.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-8 mt-6">
                  <div className="space-y-6">
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-2 ml-2">Partner 1</label>
                      <Input
                        value={partner1}
                        onChange={e => setPartner1(e.target.value)}
                        placeholder="Enter name"
                        className="font-serif text-xl"
                        autoFocus
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-2 ml-2">Partner 2</label>
                      <Input
                        value={partner2}
                        onChange={e => setPartner2(e.target.value)}
                        placeholder="Enter name"
                        className="font-serif text-xl"
                      />
                    </div>
                  </div>
                  <Button
                    type="submit"
                    className="w-full h-16 text-lg rounded-xl"
                    disabled={ensureSessionMutation.isPending || !partner1.trim() || !partner2.trim()}
                  >
                    {ensureSessionMutation.isPending ? "Saving session..." : "Create Session"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </motion.div>
        ) : (
          <motion.div
            key="share"
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -20 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="w-full max-w-lg"
          >
            <Card className="border-primary/20 shadow-2xl shadow-primary/5">
              <CardHeader className="text-center pb-2">
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", delay: 0.2 }}
                  className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4"
                >
                  <Share2 className="w-7 h-7 text-primary" />
                </motion.div>
                <CardTitle className="text-3xl">Share with {shareStep.partner2Name}</CardTitle>
                <CardDescription className="text-base mt-3">
                  Send this link so {shareStep.partner2Name} can join on their own device.
                  You'll each answer on your own phone or computer.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6 mt-2">
                <div className="flex gap-2">
                  <div className="flex-1 bg-muted/50 border border-primary/15 rounded-xl px-4 py-3 text-sm font-mono truncate select-all">
                    {shareUrl
                      ? <span className="text-muted-foreground">{shareUrl}</span>
                      : <span className="text-destructive/70 italic">Link unavailable — please go back and try again</span>
                    }
                  </div>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={handleCopy}
                    disabled={!shareUrl}
                    className="shrink-0 h-12 w-12 rounded-xl border-primary/20"
                  >
                    {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                  </Button>
                </div>

                {'share' in navigator && (
                  <Button
                    variant="outline"
                    onClick={handleNativeShare}
                    disabled={!shareUrl}
                    className="w-full h-12 rounded-xl border-primary/20 gap-2"
                  >
                    <Share2 className="w-4 h-4" />
                    Share Link
                  </Button>
                )}

                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-primary/10" />
                  </div>
                  <div className="relative flex justify-center text-xs uppercase tracking-wider text-muted-foreground/50">
                    <span className="bg-background px-3">Then</span>
                  </div>
                </div>

                <Button
                  onClick={handleStartAsPartner1}
                  disabled={!shareUrl}
                  className="w-full h-14 text-base rounded-xl gap-2"
                >
                  I'm {shareStep.partner1Name} — Start my session
                  <ArrowRight className="w-4 h-4" />
                </Button>

                <p className="text-center text-xs text-muted-foreground/60 leading-relaxed">
                  {shareStep.partner2Name} will be asked to identify themselves when they open the link.
                </p>
              </CardContent>
            </Card>
          </motion.div>
        )}

      </AnimatePresence>
    </div>
  );
}
