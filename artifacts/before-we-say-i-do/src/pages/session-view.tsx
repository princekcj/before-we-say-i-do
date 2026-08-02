import { useState, useEffect, useRef, useCallback } from 'react';
import { useRoute, useLocation } from 'wouter';
import { motion, AnimatePresence } from 'framer-motion';
import {
  useGetSession,
  useUpdateSession,
  useSaveAnswer,
  getGetSessionQueryKey
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { questions } from '@/lib/questions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { VoiceInput } from '@/components/voice-input';
import { CategoryFeedbackModal, type CategoryFeedback } from '@/components/category-feedback-modal';
import { useToast } from '@/hooks/use-toast';
import { Loader2, Lock, Unlock, PenLine, CheckCircle2 } from 'lucide-react';

const DEEPER_OFFSET = 1000;

type Answer = { id: number; sessionId: string; questionIndex: number; partner: string; answerText: string; createdAt: string };

const categoryIndexMap: Record<string, number[]> = {};
questions.forEach((q, i) => {
  if (!categoryIndexMap[q.category]) categoryIndexMap[q.category] = [];
  categoryIndexMap[q.category].push(i);
});

const CATEGORY_LAST: Record<number, string> = {};
Object.entries(categoryIndexMap).forEach(([cat, indices]) => {
  const last = Math.max(...indices);
  CATEGORY_LAST[last] = cat;
});

const categories = Object.keys(categoryIndexMap);
const NEXT_CATEGORY: Record<number, string | null> = {};
Object.entries(CATEGORY_LAST).forEach(([idxStr]) => {
  const idx = Number(idxStr);
  const currentCat = CATEGORY_LAST[idx];
  const currentCatPos = categories.indexOf(currentCat);
  NEXT_CATEGORY[idx] = currentCatPos < categories.length - 1
    ? categories[currentCatPos + 1]
    : null;
});

function getRoleKey(sessionId: string) {
  return `bwsid_role_${sessionId}`;
}

export default function SessionView() {
  const [match, params] = useRoute('/session/:id');
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const sessionId = params?.id || '';

  const [partnerRole, setPartnerRole] = useState<'partner1' | 'partner2' | null>(null);
  const [showRolePicker, setShowRolePicker] = useState(false);

  const { data: session, isLoading, isError } = useGetSession(sessionId, {
    query: {
      enabled: !!sessionId,
      queryKey: getGetSessionQueryKey(sessionId),
      refetchInterval: 3000,
    }
  });

  const updateSessionMutation = useUpdateSession();
  const saveAnswerMutation = useSaveAnswer();

  const [myText, setMyText] = useState('');
  const [myDeepText, setMyDeepText] = useState('');
  const [deeperRevealed, setDeeperRevealed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [theirTyping, setTheirTyping] = useState(false);
  const [autoSaving, setAutoSaving] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [modalLoading, setModalLoading] = useState(false);
  const [categoryFeedback, setCategoryFeedback] = useState<CategoryFeedback | null>(null);
  const [pendingNextIndex, setPendingNextIndex] = useState<number | null>(null);
  const [completingCategory, setCompletingCategory] = useState<string | null>(null);

  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    const stored = localStorage.getItem(getRoleKey(sessionId));
    if (stored === 'partner1' || stored === 'partner2') {
      setPartnerRole(stored);
    } else {
      setShowRolePicker(true);
    }
  }, [sessionId]);

  const pickRole = (role: 'partner1' | 'partner2') => {
    localStorage.setItem(getRoleKey(sessionId), role);
    setPartnerRole(role);
    setShowRolePicker(false);
  };

  const theirPartner = partnerRole === 'partner1' ? 'partner2' : 'partner1';

  const currentIndex = session?.currentQuestionIndex ?? 0;
  const question = questions[currentIndex];

  const answers = (session?.answers ?? []) as Answer[];

  const mySavedAnswer = answers.find(
    (a: Answer) => a.questionIndex === currentIndex && a.partner === partnerRole
  )?.answerText || '';

  const theirSavedAnswer = answers.find(
    (a: Answer) => a.questionIndex === currentIndex && a.partner === theirPartner
  )?.answerText || '';

  const mySavedDeepAnswer = answers.find(
    (a: Answer) => a.questionIndex === currentIndex + DEEPER_OFFSET && a.partner === partnerRole
  )?.answerText || '';

  const theirSavedDeepAnswer = answers.find(
    (a: Answer) => a.questionIndex === currentIndex + DEEPER_OFFSET && a.partner === theirPartner
  )?.answerText || '';

  const bothAnswered = mySavedAnswer.trim() !== '' && theirSavedAnswer.trim() !== '';
  const isCategoryBoundary = currentIndex in CATEGORY_LAST;

  useEffect(() => {
    if (!session || !partnerRole) return;
    if (session.completed) {
      setLocation(`/session/${session.id}/results`);
      return;
    }
    setMyText(mySavedAnswer);
    setMyDeepText(mySavedDeepAnswer);
    setDeeperRevealed(bothAnswered && !!(mySavedDeepAnswer || theirSavedDeepAnswer));
  }, [session?.currentQuestionIndex, partnerRole]);

  useEffect(() => {
    if (!sessionId || !partnerRole) return;
    const theirKey = theirPartner === 'partner1' ? 'partner1Typing' : 'partner2Typing';
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/sessions/${sessionId}/presence`);
        const data = await res.json();
        setTheirTyping(!!data[theirKey]);
      } catch {}
    }, 2000);
    return () => clearInterval(interval);
  }, [sessionId, partnerRole, theirPartner]);

  const sendTypingHeartbeat = useCallback(() => {
    if (!sessionId || !partnerRole) return;
    fetch(`/api/sessions/${sessionId}/typing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ partner: partnerRole }),
    }).catch(() => {});
  }, [sessionId, partnerRole]);

  const triggerAutoSave = useCallback((text: string, questionIdx: number) => {
    if (!sessionId || !partnerRole || !text.trim()) return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(async () => {
      try {
        setAutoSaving(true);
        await saveAnswerMutation.mutateAsync({
          id: sessionId,
          data: { questionIndex: questionIdx, partner: partnerRole, answerText: text.trim() }
        });
        queryClient.invalidateQueries({ queryKey: getGetSessionQueryKey(sessionId) });
      } catch {} finally {
        setAutoSaving(false);
      }
    }, 1500);
  }, [sessionId, partnerRole, saveAnswerMutation, queryClient]);

  const handleMyTextChange = (value: string) => {
    setMyText(value);
    sendTypingHeartbeat();
    triggerAutoSave(value, currentIndex);
  };

  const handleMyDeepTextChange = (value: string) => {
    setMyDeepText(value);
    sendTypingHeartbeat();
    triggerAutoSave(value, currentIndex + DEEPER_OFFSET);
  };

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-background text-primary"><Loader2 className="h-8 w-8 animate-spin" /></div>;
  }

  if (isError || !session) {
    return <div className="min-h-screen flex items-center justify-center text-destructive">Session not found.</div>;
  }

  const myName = partnerRole === 'partner1' ? session.partner1Name : session.partner2Name;
  const theirName = partnerRole === 'partner1' ? session.partner2Name : session.partner1Name;

  const fetchCategoryFeedback = async (category: string) => {
    const indices = categoryIndexMap[category] ?? [];
    const allAnswers = (session.answers ?? []) as Answer[];
    const qaPairs = indices.map((qIdx) => ({
      question: questions[qIdx].question,
      partner1Answer: allAnswers.find((a: Answer) => a.questionIndex === qIdx && a.partner === 'partner1')?.answerText || '',
      partner2Answer: allAnswers.find((a: Answer) => a.questionIndex === qIdx && a.partner === 'partner2')?.answerText || '',
    }));
    const currentQaPair = qaPairs.find((_, i) => indices[i] === currentIndex);
    if (currentQaPair) {
      const p1Text = partnerRole === 'partner1' ? myText : theirSavedAnswer;
      const p2Text = partnerRole === 'partner2' ? myText : theirSavedAnswer;
      if (p1Text.trim()) currentQaPair.partner1Answer = p1Text.trim();
      if (p2Text.trim()) currentQaPair.partner2Answer = p2Text.trim();
    }
    const response = await fetch(`/api/sessions/${session.id}/analyze-category`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category,
        partner1Name: session.partner1Name,
        partner2Name: session.partner2Name,
        qaPairs,
      }),
    });
    if (!response.ok) throw new Error('Failed to get category feedback');
    return response.json() as Promise<CategoryFeedback>;
  };

  const handleSaveAndNavigate = async (direction: 'next' | 'prev' | 'complete') => {
    if (direction === 'next' && !bothAnswered) {
      toast({
        title: "Waiting for both answers",
        description: `${theirName} hasn't answered yet. Both partners need to answer before moving on.`,
        variant: "destructive"
      });
      return;
    }

    setIsSaving(true);
    try {
      if (myText.trim() && partnerRole) {
        await saveAnswerMutation.mutateAsync({
          id: session.id,
          data: { questionIndex: currentIndex, partner: partnerRole, answerText: myText.trim() }
        });
      }
      if (deeperRevealed && myDeepText.trim() && partnerRole) {
        await saveAnswerMutation.mutateAsync({
          id: session.id,
          data: { questionIndex: currentIndex + DEEPER_OFFSET, partner: partnerRole, answerText: myDeepText.trim() }
        });
      }

      if (direction === 'complete') {
        await updateSessionMutation.mutateAsync({ id: session.id, data: { completed: true } });
        setLocation(`/session/${session.id}/analyzing`);
        return;
      }

      if (direction === 'prev') {
        const newIndex = currentIndex - 1;
        await updateSessionMutation.mutateAsync({ id: session.id, data: { currentQuestionIndex: newIndex } });
        queryClient.invalidateQueries({ queryKey: getGetSessionQueryKey(session.id) });
        return;
      }

      const nextIndex = currentIndex + 1;
      if (isCategoryBoundary && bothAnswered) {
        const cat = CATEGORY_LAST[currentIndex];
        setCompletingCategory(cat);
        setPendingNextIndex(nextIndex);
        setCategoryFeedback(null);
        setShowModal(true);
        setModalLoading(true);
        try {
          const feedback = await fetchCategoryFeedback(cat);
          setCategoryFeedback(feedback);
        } catch {
          setShowModal(false);
          await updateSessionMutation.mutateAsync({ id: session.id, data: { currentQuestionIndex: nextIndex } });
          queryClient.invalidateQueries({ queryKey: getGetSessionQueryKey(session.id) });
        } finally {
          setModalLoading(false);
        }
      } else {
        await updateSessionMutation.mutateAsync({ id: session.id, data: { currentQuestionIndex: nextIndex } });
        queryClient.invalidateQueries({ queryKey: getGetSessionQueryKey(session.id) });
      }
    } catch (err: any) {
      toast({ title: "Failed to save progress", description: err.message, variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleModalContinue = async () => {
    if (pendingNextIndex === null) return;
    setShowModal(false);
    try {
      await updateSessionMutation.mutateAsync({ id: session.id, data: { currentQuestionIndex: pendingNextIndex } });
      queryClient.invalidateQueries({ queryKey: getGetSessionQueryKey(session.id) });
    } catch (err: any) {
      toast({ title: "Failed to navigate", description: err.message, variant: "destructive" });
    }
  };

  const handleVoiceInput = (setter: (v: string) => void, current: string) => (transcript: string) => {
    const space = current.length > 0 && !current.endsWith(' ') ? ' ' : '';
    const next = current + space + transcript;
    setter(next);
    sendTypingHeartbeat();
    triggerAutoSave(next, currentIndex);
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <CategoryFeedbackModal
        open={showModal}
        loading={modalLoading}
        category={completingCategory ?? ''}
        nextCategory={completingCategory ? (NEXT_CATEGORY[currentIndex] ?? null) : null}
        feedback={categoryFeedback}
        onContinue={handleModalContinue}
      />

      {/* Role picker overlay */}
      <AnimatePresence>
        {showRolePicker && session && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-background/90 backdrop-blur-sm p-4 sm:p-6"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              transition={{ type: "spring", damping: 20 }}
              className="w-full max-w-sm bg-white rounded-3xl border border-primary/20 shadow-2xl shadow-primary/10 p-6 sm:p-8 text-center"
            >
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4 sm:mb-5">
                <PenLine className="w-5 h-5 sm:w-6 sm:h-6 text-primary" />
              </div>
              <h2 className="text-xl sm:text-2xl font-serif text-foreground mb-2">Which one are you?</h2>
              <p className="text-sm text-muted-foreground mb-6 sm:mb-8">
                Each partner answers on their own device. Pick your name to get started.
              </p>
              <div className="flex flex-col gap-3">
                <Button
                  onClick={() => pickRole('partner1')}
                  className="h-12 sm:h-14 text-base sm:text-lg rounded-xl"
                >
                  I'm {session.partner1Name}
                </Button>
                <Button
                  onClick={() => pickRole('partner2')}
                  variant="outline"
                  className="h-12 sm:h-14 text-base sm:text-lg rounded-xl border-primary/20"
                >
                  I'm {session.partner2Name}
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 w-full max-w-6xl mx-auto p-4 md:p-8 flex flex-col justify-between">
        <main className="flex-1 mt-8 md:mt-16">
          <AnimatePresence mode="wait">
            <motion.div
              key={currentIndex}
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.5, ease: "easeInOut" }}
            >
              <header className="mb-12 text-center max-w-4xl mx-auto">
                <Badge className="mb-6 bg-primary/10 text-primary border-primary/20 px-4 py-1.5 text-xs shadow-sm">
                  {question.category}
                </Badge>
                <h2 className="text-4xl md:text-5xl lg:text-6xl font-serif text-foreground mb-6 leading-tight text-balance">
                  {question.question}
                </h2>
              </header>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 md:gap-8">
                {/* My card — editable */}
                <div className="flex flex-col h-full bg-white/70 backdrop-blur-md p-6 md:p-8 rounded-3xl border-2 border-primary/30 shadow-xl shadow-primary/5 transition-all duration-300 ring-2 ring-primary/10">
                  <div className="flex justify-between items-center mb-6">
                    <div className="flex items-center gap-2">
                      <h3 className="font-serif text-2xl text-foreground capitalize tracking-wide">
                        {myName}
                      </h3>
                      <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full font-medium">You</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {autoSaving && <span className="text-xs text-muted-foreground/60 animate-pulse">Saving…</span>}
                      <VoiceInput onTranscription={handleVoiceInput(setMyText, myText)} />
                    </div>
                  </div>
                  <Textarea
                    className="flex-1 min-h-[200px] resize-none bg-transparent border-transparent shadow-none focus-visible:ring-0 text-lg leading-relaxed text-foreground placeholder:text-muted-foreground/40 p-0 font-sans"
                    placeholder="Type or speak your reflection here..."
                    value={myText}
                    onChange={e => handleMyTextChange(e.target.value)}
                  />
                </div>

                {/* Their card — read-only */}
                <div className="flex flex-col h-full bg-white/40 backdrop-blur-md p-6 md:p-8 rounded-3xl border border-primary/15 shadow-lg shadow-primary/3 transition-all duration-300">
                  <div className="flex justify-between items-center mb-6">
                    <h3 className="font-serif text-2xl text-foreground/80 capitalize tracking-wide">
                      {theirName || (partnerRole === 'partner1' ? session.partner2Name : session.partner1Name)}
                    </h3>
                    <AnimatePresence>
                      {theirTyping && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.8 }}
                          className="flex items-center gap-1.5 text-xs text-primary/70 bg-primary/8 px-3 py-1 rounded-full"
                        >
                          <span className="flex gap-0.5">
                            <span className="w-1.5 h-1.5 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                            <span className="w-1.5 h-1.5 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                            <span className="w-1.5 h-1.5 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                          </span>
                          typing
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Show their answer only once BOTH partners have answered — prevents influence */}
                  {bothAnswered && theirSavedAnswer ? (
                    <p className="flex-1 min-h-[200px] text-lg leading-relaxed text-foreground/75 font-sans whitespace-pre-wrap">
                      {theirSavedAnswer}
                    </p>
                  ) : theirSavedAnswer && !bothAnswered ? (
                    // They've answered but you haven't yet — show confirmation, hide text
                    <div className="flex-1 min-h-[200px] flex flex-col items-center justify-center gap-3">
                      <CheckCircle2 className="h-8 w-8 text-primary/50" />
                      <p className="text-sm font-medium text-primary/60">{theirName} has answered</p>
                      <p className="text-xs text-muted-foreground/50 text-center max-w-[180px]">
                        Their response will appear once you've answered too
                      </p>
                    </div>
                  ) : (
                    <div className="flex-1 min-h-[200px] flex flex-col items-center justify-center gap-3">
                      <div className="flex gap-1">
                        <span className="w-2 h-2 bg-primary/25 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="w-2 h-2 bg-primary/25 rounded-full animate-bounce" style={{ animationDelay: '200ms' }} />
                        <span className="w-2 h-2 bg-primary/25 rounded-full animate-bounce" style={{ animationDelay: '400ms' }} />
                      </div>
                      <p className="text-sm text-muted-foreground/50 text-center">
                        Waiting for {theirName || 'your partner'} to answer…
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Deeper question */}
              <div className="mt-10 flex flex-col items-center gap-6">
                {!deeperRevealed ? (
                  <button
                    onClick={() => bothAnswered && setDeeperRevealed(true)}
                    disabled={!bothAnswered}
                    className={`group flex items-center gap-3 px-8 py-4 rounded-full border-2 text-base font-medium transition-all duration-300 ${
                      bothAnswered
                        ? 'border-primary/40 text-primary bg-primary/5 hover:bg-primary/10 hover:border-primary/60 cursor-pointer'
                        : 'border-muted/40 text-muted-foreground/50 bg-transparent cursor-not-allowed'
                    }`}
                  >
                    {bothAnswered
                      ? <Unlock className="h-4 w-4 text-primary" />
                      : <Lock className="h-4 w-4 text-muted-foreground/40" />
                    }
                    <span>
                      {bothAnswered
                        ? 'Reveal deeper question'
                        : 'Both must answer to unlock deeper question'}
                    </span>
                  </button>
                ) : (
                  <AnimatePresence>
                    <motion.div
                      key="deeper"
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.6, ease: "easeOut" }}
                      className="w-full"
                    >
                      <div className="text-center mb-8">
                        <span className="text-xs font-semibold tracking-[0.3em] text-primary/60 uppercase">Go deeper</span>
                        <p className="mt-3 text-2xl md:text-3xl font-serif text-primary italic">
                          "{question.deeper}"
                        </p>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 md:gap-8">
                        {/* My deep card */}
                        <div className="flex flex-col h-full bg-primary/5 backdrop-blur-md p-6 md:p-8 rounded-3xl border-2 border-primary/25 shadow-lg transition-all duration-300">
                          <div className="flex justify-between items-center mb-6">
                            <div className="flex items-center gap-2">
                              <h3 className="font-serif text-2xl text-foreground capitalize tracking-wide">
                                {myName}
                              </h3>
                              <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full font-medium">You</span>
                            </div>
                            <VoiceInput onTranscription={handleVoiceInput(setMyDeepText, myDeepText)} />
                          </div>
                          <Textarea
                            className="flex-1 min-h-[160px] resize-none bg-transparent border-transparent shadow-none focus-visible:ring-0 text-lg leading-relaxed text-foreground placeholder:text-muted-foreground/40 p-0 font-sans"
                            placeholder="Reflect a little deeper..."
                            value={myDeepText}
                            onChange={e => handleMyDeepTextChange(e.target.value)}
                          />
                        </div>

                        {/* Their deep card */}
                        <div className="flex flex-col h-full bg-primary/3 backdrop-blur-md p-6 md:p-8 rounded-3xl border border-primary/15 shadow-lg transition-all duration-300">
                          <div className="flex justify-between items-center mb-6">
                            <h3 className="font-serif text-2xl text-foreground/80 capitalize tracking-wide">
                              {theirName}
                            </h3>
                            <AnimatePresence>
                              {theirTyping && (
                                <motion.div
                                  initial={{ opacity: 0, scale: 0.8 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={{ opacity: 0, scale: 0.8 }}
                                  className="flex items-center gap-1.5 text-xs text-primary/70 bg-primary/8 px-3 py-1 rounded-full"
                                >
                                  <span className="flex gap-0.5">
                                    <span className="w-1.5 h-1.5 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                                    <span className="w-1.5 h-1.5 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                                    <span className="w-1.5 h-1.5 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                                  </span>
                                  typing
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                          {/* Hide deep answer until both have answered — same rule as the main answer */}
                          {(() => {
                            const bothDeepAnswered = mySavedDeepAnswer.trim() !== '' && theirSavedDeepAnswer.trim() !== '';
                            if (bothDeepAnswered && theirSavedDeepAnswer) {
                              return (
                                <p className="flex-1 min-h-[160px] text-lg leading-relaxed text-foreground/75 font-sans whitespace-pre-wrap">
                                  {theirSavedDeepAnswer}
                                </p>
                              );
                            }
                            if (theirSavedDeepAnswer && !bothDeepAnswered) {
                              return (
                                <div className="flex-1 min-h-[160px] flex flex-col items-center justify-center gap-3">
                                  <CheckCircle2 className="h-7 w-7 text-primary/50" />
                                  <p className="text-sm font-medium text-primary/60">{theirName} has answered</p>
                                  <p className="text-xs text-muted-foreground/50 text-center max-w-[180px]">Reveals when you've both responded</p>
                                </div>
                              );
                            }
                            return (
                              <div className="flex-1 min-h-[160px] flex items-center justify-center">
                                <p className="text-sm text-muted-foreground/50 text-center">
                                  Waiting for {theirName}'s deeper answer…
                                </p>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </motion.div>
                  </AnimatePresence>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </main>

        <footer className="mt-16 flex justify-between items-center border-t border-primary/15 pt-8 pb-8">
          <Button
            variant="ghost"
            onClick={() => handleSaveAndNavigate('prev')}
            disabled={currentIndex === 0 || isSaving}
            className="text-muted-foreground hover:text-foreground text-lg px-2"
          >
            Previous
          </Button>

          <div className="flex flex-col items-center gap-2">
            <span className="text-sm font-bold text-primary tracking-[0.2em] uppercase">
              {currentIndex + 1} <span className="text-muted-foreground/50 mx-1">/</span> {questions.length}
            </span>
            <div className="w-32 h-1 bg-primary/10 rounded-full overflow-hidden hidden md:block">
              <div
                className="h-full bg-primary transition-all duration-500 ease-out"
                style={{ width: `${((currentIndex + 1) / questions.length) * 100}%` }}
              />
            </div>
            {!bothAnswered && !isSaving && (
              <span className="text-xs text-muted-foreground/50 hidden md:block">
                Waiting for {theirName}…
              </span>
            )}
          </div>

          {currentIndex === questions.length - 1 ? (
            <Button
              onClick={() => handleSaveAndNavigate('complete')}
              disabled={isSaving || !bothAnswered}
              className="px-8"
            >
              {isSaving ? <Loader2 className="h-5 w-5 animate-spin mr-2" /> : null}
              Complete
            </Button>
          ) : (
            <Button
              onClick={() => handleSaveAndNavigate('next')}
              disabled={isSaving || !bothAnswered}
              className="px-8"
            >
              {isSaving ? <Loader2 className="h-5 w-5 animate-spin mr-2" /> : null}
              {isCategoryBoundary && bothAnswered ? 'Next →' : 'Next'}
            </Button>
          )}
        </footer>
      </div>
    </div>
  );
}
