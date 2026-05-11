import { Link } from "wouter";
import { motion } from "framer-motion";
import {
  Heart,
  HeartHandshake,
  HeartPulse,
  Sparkles,
  Star,
  Infinity,
  Gem,
  Gift,
  Music,
  Flame,
  Crown,
  Smile,
  Sun,
  Moon,
  Feather,
  Flower2,
  Bird,
  Zap,
} from "lucide-react";
import { IconCloud } from "@/components/icon-cloud";
import { useLocalSession } from "@/hooks/use-local-session";

const loveIcons = [
  <Heart fill="currentColor" />,
  <HeartHandshake />,
  <HeartPulse />,
  <Sparkles />,
  <Star fill="currentColor" />,
  <Infinity />,
  <Gem />,
  <Gift />,
  <Music />,
  <Flame />,
  <Crown />,
  <Smile />,
  <Sun />,
  <Moon />,
  <Feather />,
  <Flower2 />,
  <Bird />,
  <Zap />,
];

export default function Home() {
  const { sessionId, isLoaded } = useLocalSession();

  if (!isLoaded) return null;

  return (
    <div className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden bg-background">
      {/* Soft gradient blobs */}
      <div className="absolute top-[-20%] left-[-10%] w-[60%] h-[60%] bg-primary/5 rounded-full blur-[120px] z-0" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[60%] h-[60%] bg-primary/8 rounded-full blur-[150px] z-0" />

      {/* Icon cloud — background layer, centered */}
      <motion.div
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 1.6, ease: "easeOut", delay: 0.2 }}
        className="absolute inset-0 flex items-center justify-center z-0 pointer-events-none"
      >
        <div style={{ opacity: 0.55 }}>
          <IconCloud icons={loveIcons} />
        </div>
      </motion.div>

      {/* Foreground text content — centered */}
      <motion.div
        initial={{ opacity: 0, y: 28 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1, ease: "easeOut" }}
        className="relative z-10 flex flex-col items-center text-center max-w-2xl"
      >
        <motion.span
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5, duration: 1 }}
          className="text-primary font-semibold tracking-[0.3em] text-sm uppercase mb-8 block"
        >
          A Premarital Journey
        </motion.span>

        <h1 className="text-5xl md:text-7xl font-serif text-foreground mb-8 leading-[1.1]">
          Before We <br />
          <span className="text-primary italic font-serif relative">
            Say I Do
            <svg
              className="absolute -bottom-2 left-0 w-full h-3 text-primary/30"
              viewBox="0 0 100 20"
              preserveAspectRatio="none"
            >
              <path
                d="M0,10 Q50,20 100,10"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
            </svg>
          </span>
        </h1>

        <p className="text-muted-foreground text-lg md:text-xl mb-12 leading-relaxed font-sans max-w-xl text-balance">
          Sixteen meaningful questions to deepen your connection, align your
          visions, and build a beautiful foundation for a lifetime of love.
        </p>

        <div className="flex flex-col sm:flex-row gap-5 items-center">
          <Link
            href="/setup"
            className="inline-flex h-14 items-center justify-center rounded-full bg-primary px-10 text-base font-medium tracking-wide text-primary-foreground shadow-xl shadow-primary/20 hover:bg-primary/90 hover:shadow-2xl hover:-translate-y-1 transition-all duration-300"
          >
            Begin Your Journey
          </Link>

          {sessionId && (
            <Link
              href={`/session/${sessionId}`}
              className="inline-flex h-14 items-center justify-center rounded-full border-2 border-primary/20 bg-white/50 backdrop-blur-sm px-10 text-base font-medium text-primary shadow-sm hover:bg-white/80 hover:border-primary/40 transition-all duration-300"
            >
              Resume Session
            </Link>
          )}
        </div>
      </motion.div>
    </div>
  );
}
