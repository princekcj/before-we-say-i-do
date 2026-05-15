import { motion, AnimatePresence } from "framer-motion";
import { Loader2, Sparkles, TrendingUp, Compass, ArrowRight } from "lucide-react";

export interface CategoryFeedback {
  title: string;
  insight: string;
  harmony: "aligned" | "growing" | "exploring";
  tip: string;
}

interface CategoryFeedbackModalProps {
  open: boolean;
  loading: boolean;
  category: string;
  nextCategory: string | null;
  feedback: CategoryFeedback | null;
  onContinue: () => void;
}

const CATEGORY_ICONS: Record<string, string> = {
  COMMUNICATION: "💬",
  FINANCES: "💰",
  FAMILY: "🏡",
  FAITH: "✝️",
  LOVE: "❤️",
  CONNECTION: "🌟",
};

const HARMONY_CONFIG = {
  aligned: {
    label: "Beautifully Aligned",
    color: "text-emerald-700",
    bg: "bg-emerald-50 border-emerald-200",
    icon: Sparkles,
  },
  growing: {
    label: "Growing Together",
    color: "text-primary",
    bg: "bg-primary/8 border-primary/25",
    icon: TrendingUp,
  },
  exploring: {
    label: "Exploring Together",
    color: "text-amber-700",
    bg: "bg-amber-50 border-amber-200",
    icon: Compass,
  },
};

export function CategoryFeedbackModal({
  open,
  loading,
  category,
  nextCategory,
  feedback,
  onContinue,
}: CategoryFeedbackModalProps) {
  const harmony = feedback?.harmony ?? "growing";
  const harmonyConfig = HARMONY_CONFIG[harmony] || HARMONY_CONFIG.growing;
  const HarmonyIcon = harmonyConfig.icon;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/20 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-lg bg-background rounded-3xl shadow-2xl shadow-primary/10 border border-primary/15 overflow-hidden max-h-[90vh] flex flex-col"
          >
            {/* Header band */}
            <div className="bg-gradient-to-r from-primary/12 via-primary/8 to-transparent px-5 sm:px-8 pt-6 sm:pt-8 pb-5 sm:pb-6 border-b border-primary/10 flex-shrink-0">
              <div className="flex items-center gap-3 mb-1">
                <span className="text-3xl" role="img">
                  {CATEGORY_ICONS[category] ?? "✨"}
                </span>
                <span className="text-xs font-bold tracking-[0.25em] text-primary/60 uppercase">
                  {category}
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-serif text-foreground leading-snug">
                {loading ? "Reflecting on your answers…" : feedback?.title ?? "Section Complete"}
              </h2>
            </div>

            {/* Body */}
            <div className="px-5 sm:px-8 py-5 sm:py-6 space-y-5 overflow-y-auto flex-1">
              {loading ? (
                <div className="flex flex-col items-center justify-center py-8 gap-4 text-muted-foreground">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                  <p className="text-sm">Reading your hearts…</p>
                </div>
              ) : feedback ? (
                <>
                  {/* Harmony badge */}
                  <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-sm font-medium ${harmonyConfig.bg} ${harmonyConfig.color}`}>
                    <HarmonyIcon className="h-3.5 w-3.5" />
                    {harmonyConfig.label}
                  </div>

                  {/* Insight */}
                  <p className="text-foreground/80 leading-relaxed text-base">
                    {feedback.insight}
                  </p>

                  {/* Tip */}
                  <div className="bg-primary/6 border border-primary/15 rounded-2xl p-4">
                    <p className="text-xs font-bold tracking-[0.2em] text-primary/60 uppercase mb-1">
                      Reflection for this week
                    </p>
                    <p className="text-sm text-foreground/75 leading-relaxed">
                      {feedback.tip}
                    </p>
                  </div>
                </>
              ) : null}
            </div>

            {/* Footer */}
            {!loading && (
              <div className="px-5 sm:px-8 pb-6 sm:pb-8 pt-2 flex-shrink-0">
                <button
                  onClick={onContinue}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary text-primary-foreground font-medium tracking-wide text-sm shadow-lg shadow-primary/20 hover:bg-primary/90 hover:-translate-y-0.5 transition-all duration-200"
                  style={{ height: "52px" }}
                >
                  {nextCategory ? (
                    <>
                      Continue to {nextCategory.charAt(0) + nextCategory.slice(1).toLowerCase()}
                      <ArrowRight className="h-4 w-4" />
                    </>
                  ) : (
                    <>
                      View Final Results
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
