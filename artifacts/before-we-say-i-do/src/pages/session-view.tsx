import { useState, useEffect } from 'react';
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
import { Loader2, Lock, Unlock } from 'lucide-react';

const DEEPER_OFFSET = 1000;

// Build a map of category → sorted question indices
const categoryIndexMap: Record<string, number[]> = {};
questions.forEach((q, i) => {
  if (!categoryIndexMap[q.category]) categoryIndexMap[q.category] = [];
  categoryIndexMap[q.category].push(i);
});

// Last question index of each category (where we show per-category feedback)
const CATEGORY_LAST: Record<number, string> = {};
Object.entries(categoryIndexMap).forEach(([cat, indices]) => {
  const last = Math.max(...indices);
  CATEGORY_LAST[last] = cat;
});

// Next category name after each boundary index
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

export default function SessionView() {
  const [match, params] = useRoute('/session/:id');
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: session, isLoading, isError } = useGetSession(params?.id || '', {
    query: { enabled: !!params?.id, queryKey: getGetSessionQueryKey(params?.id || '') }
  });

  const updateSessionMutation = useUpdateSession();
  const saveAnswerMutation = useSaveAnswer();

  const [p1Text, setP1Text] = useState('');
  const [p2Text, setP2Text] = useState('');
  const [p1DeepText, setP1DeepText] = useState('');
  const [p2DeepText, setP2DeepText] = useState('');
  const [deeperRevealed, setDeeperRevealed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Category feedback modal state
  const [showModal, setShowModal] = useState(false);
  const [modalLoading, setModalLoading] = useState(false);
  const [categoryFeedback, setCategoryFeedback] = useState<CategoryFeedback | null>(null);
  const [pendingNextIndex, setPendingNextIndex] = useState<number | null>(null);
  const [completingCategory, setCompletingCategory] = useState<string | null>(null);

  useEffect(() => {
    if (session) {
      if (session.completed) {
        setLocation(`/session/${session.id}/results`);
        return;
      }
      
      const idx = session.currentQuestionIndex;
      const p1Answer = session.answers?.find(a => a.questionIndex === idx && a.partner === 'partner1');
      const p2Answer = session.answers?.find(a => a.questionIndex === idx && a.partner === 'partner2');
      const p1DeepAnswer = session.answers?.find(a => a.questionIndex === idx + DEEPER_OFFSET && a.partner === 'partner1');
      const p2DeepAnswer = session.answers?.find(a => a.questionIndex === idx + DEEPER_OFFSET && a.partner === 'partner2');
      
      setP1Text(p1Answer?.answerText || '');
      setP2Text(p2Answer?.answerText || '');
      setP1DeepText(p1DeepAnswer?.answerText || '');
      setP2DeepText(p2DeepAnswer?.answerText || '');

      const hasBothMain = !!(p1Answer?.answerText && p2Answer?.answerText);
      const hasDeepAnswers = !!(p1DeepAnswer?.answerText || p2DeepAnswer?.answerText);
      setDeeperRevealed(hasBothMain && hasDeepAnswers);
    }
  }, [session?.currentQuestionIndex, session?.answers, session?.completed]);

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-background text-primary"><Loader2 className="h-8 w-8 animate-spin" /></div>;
  }

  if (isError || !session) {
    return <div className="min-h-screen flex items-center justify-center text-destructive">Session not found.</div>;
  }

  const currentIndex = session.currentQuestionIndex;
  const question = questions[currentIndex];
  const bothAnswered = p1Text.trim() !== '' && p2Text.trim() !== '';
  const isCategoryBoundary = currentIndex in CATEGORY_LAST;

  const saveCurrentAnswers = async () => {
    const promises = [];
    if (p1Text.trim()) {
      promises.push(saveAnswerMutation.mutateAsync({ id: session.id, data: { questionIndex: currentIndex, partner: 'partner1', answerText: p1Text.trim() } }));
    }
    if (p2Text.trim()) {
      promises.push(saveAnswerMutation.mutateAsync({ id: session.id, data: { questionIndex: currentIndex, partner: 'partner2', answerText: p2Text.trim() } }));
    }
    if (deeperRevealed && p1DeepText.trim()) {
      promises.push(saveAnswerMutation.mutateAsync({ id: session.id, data: { questionIndex: currentIndex + DEEPER_OFFSET, partner: 'partner1', answerText: p1DeepText.trim() } }));
    }
    if (deeperRevealed && p2DeepText.trim()) {
      promises.push(saveAnswerMutation.mutateAsync({ id: session.id, data: { questionIndex: currentIndex + DEEPER_OFFSET, partner: 'partner2', answerText: p2DeepText.trim() } }));
    }
    await Promise.all(promises);
  };

  const fetchCategoryFeedback = async (category: string, nextIdx: number) => {
    const indices = categoryIndexMap[category] ?? [];
    const allAnswers = session.answers ?? [];

    const qaPairs = indices.map((qIdx) => ({
      question: questions[qIdx].question,
      partner1Answer: allAnswers.find(a => a.questionIndex === qIdx && a.partner === 'partner1')?.answerText || '',
      partner2Answer: allAnswers.find(a => a.questionIndex === qIdx && a.partner === 'partner2')?.answerText || '',
    }));

    // Also include the just-typed current answer (not yet in session.answers)
    const currentQaPair = qaPairs.find((_, i) => indices[i] === currentIndex);
    if (currentQaPair) {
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
    setIsSaving(true);
    try {
      await saveCurrentAnswers();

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

      // direction === 'next'
      const nextIndex = currentIndex + 1;

      // Check if this is the last question of a category (show per-category feedback)
      if (isCategoryBoundary && bothAnswered) {
        const cat = CATEGORY_LAST[currentIndex];
        setCompletingCategory(cat);
        setPendingNextIndex(nextIndex);
        setCategoryFeedback(null);
        setShowModal(true);
        setModalLoading(true);

        try {
          const feedback = await fetchCategoryFeedback(cat, nextIndex);
          setCategoryFeedback(feedback);
        } catch {
          // If AI call fails, just close and navigate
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

  const handleVoiceInput = (setter: React.Dispatch<React.SetStateAction<string>>) => (transcript: string) => {
    setter(prev => {
      const space = prev.length > 0 && !prev.endsWith(' ') ? ' ' : '';
      return prev + space + transcript;
    });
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
              
              {/* Main answer cards */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 md:gap-8">
                <div className="flex flex-col h-full bg-white/70 backdrop-blur-md p-6 md:p-8 rounded-3xl border border-primary/20 shadow-xl shadow-primary/5 hover:shadow-primary/10 transition-all duration-300">
                  <div className="flex justify-between items-center mb-6">
                    <h3 className="font-serif text-2xl text-foreground capitalize tracking-wide">
                      {session.partner1Name}
                    </h3>
                    <VoiceInput onTranscription={handleVoiceInput(setP1Text)} />
                  </div>
                  <Textarea 
                    className="flex-1 min-h-[200px] resize-none bg-transparent border-transparent shadow-none focus-visible:ring-0 text-lg leading-relaxed text-foreground placeholder:text-muted-foreground/40 p-0 font-sans"
                    placeholder="Type or speak your reflection here..."
                    value={p1Text}
                    onChange={e => setP1Text(e.target.value)}
                  />
                </div>

                <div className="flex flex-col h-full bg-white/70 backdrop-blur-md p-6 md:p-8 rounded-3xl border border-primary/20 shadow-xl shadow-primary/5 hover:shadow-primary/10 transition-all duration-300">
                  <div className="flex justify-between items-center mb-6">
                    <h3 className="font-serif text-2xl text-foreground capitalize tracking-wide">
                      {session.partner2Name}
                    </h3>
                    <VoiceInput onTranscription={handleVoiceInput(setP2Text)} />
                  </div>
                  <Textarea 
                    className="flex-1 min-h-[200px] resize-none bg-transparent border-transparent shadow-none focus-visible:ring-0 text-lg leading-relaxed text-foreground placeholder:text-muted-foreground/40 p-0 font-sans"
                    placeholder="Type or speak your reflection here..."
                    value={p2Text}
                    onChange={e => setP2Text(e.target.value)}
                  />
                </div>
              </div>

              {/* Deeper question reveal */}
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
                        : 'Answer above to unlock deeper question'}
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
                        <div className="flex flex-col h-full bg-primary/5 backdrop-blur-md p-6 md:p-8 rounded-3xl border border-primary/30 shadow-lg transition-all duration-300">
                          <div className="flex justify-between items-center mb-6">
                            <h3 className="font-serif text-2xl text-foreground capitalize tracking-wide">
                              {session.partner1Name}
                            </h3>
                            <VoiceInput onTranscription={handleVoiceInput(setP1DeepText)} />
                          </div>
                          <Textarea 
                            className="flex-1 min-h-[160px] resize-none bg-transparent border-transparent shadow-none focus-visible:ring-0 text-lg leading-relaxed text-foreground placeholder:text-muted-foreground/40 p-0 font-sans"
                            placeholder="Reflect a little deeper..."
                            value={p1DeepText}
                            onChange={e => setP1DeepText(e.target.value)}
                          />
                        </div>

                        <div className="flex flex-col h-full bg-primary/5 backdrop-blur-md p-6 md:p-8 rounded-3xl border border-primary/30 shadow-lg transition-all duration-300">
                          <div className="flex justify-between items-center mb-6">
                            <h3 className="font-serif text-2xl text-foreground capitalize tracking-wide">
                              {session.partner2Name}
                            </h3>
                            <VoiceInput onTranscription={handleVoiceInput(setP2DeepText)} />
                          </div>
                          <Textarea 
                            className="flex-1 min-h-[160px] resize-none bg-transparent border-transparent shadow-none focus-visible:ring-0 text-lg leading-relaxed text-foreground placeholder:text-muted-foreground/40 p-0 font-sans"
                            placeholder="Reflect a little deeper..."
                            value={p2DeepText}
                            onChange={e => setP2DeepText(e.target.value)}
                          />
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
          </div>

          {currentIndex === questions.length - 1 ? (
            <Button 
              onClick={() => handleSaveAndNavigate('complete')} 
              disabled={isSaving} 
              className="px-8"
            >
              {isSaving ? <Loader2 className="h-5 w-5 animate-spin mr-2" /> : null}
              Complete
            </Button>
          ) : (
            <Button 
              onClick={() => handleSaveAndNavigate('next')} 
              disabled={isSaving}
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
