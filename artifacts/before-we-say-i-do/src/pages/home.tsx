import { Link } from "wouter";
import { Helmet } from "react-helmet-async";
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
    <div className="min-h-screen flex flex-col items-center justify-center p-6 relative overflow-hidden bg-background">
      <Helmet>
        <title>Before We Say I Do | Premarital Questions for Couples</title>
        <link rel="canonical" href={`${window.location.origin}/`} />
      </Helmet>

      {/* Soft gradient blobs */}
      <div className="absolute top-[-20%] left-[-10%] w-[60%] h-[60%] bg-primary/5 rounded-full blur-[120px] z-0" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[60%] h-[60%] bg-primary/8 rounded-full blur-[150px] z-0" />

      {/* Icon cloud — floats above the title, no overlap */}
      <motion.div
        initial={{ opacity: 0, scale: 0.88, y: -8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 1.4, ease: "easeOut", delay: 0.15 }}
        className="relative z-0 pointer-events-none"
      >
        <div style={{ opacity: 0.75 }}>
          <IconCloud icons={loveIcons} />
        </div>
      </motion.div>

      {/* Text content — below the cloud */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1, ease: "easeOut", delay: 0.4 }}
        className="relative z-10 flex flex-col items-center text-center max-w-2xl -mt-4"
      >
        <motion.span
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6, duration: 1 }}
          className="text-primary font-semibold tracking-[0.3em] text-xs uppercase mb-4 block"
        >
          A Premarital Journey
        </motion.span>

        <h1 className="text-4xl md:text-6xl font-serif text-foreground mb-4 leading-[1.1]">
          Before We <br />
          <span className="text-primary italic font-serif relative">
            Say I Do
            <svg
              className="absolute -bottom-1 left-0 w-full h-3 text-primary/30"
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

        <p className="text-muted-foreground text-base md:text-lg mb-8 leading-relaxed font-sans max-w-lg text-balance">
          16 scenario-based questions across 6 topics — designed to spark real
          conversations, reveal what matters, and build a beautiful foundation
          for a lifetime of love.
        </p>

        <div className="flex flex-col sm:flex-row gap-4 items-center">
          <Link
            href="/setup"
            className="inline-flex h-12 items-center justify-center rounded-full bg-primary px-9 text-sm font-medium tracking-wide text-primary-foreground shadow-xl shadow-primary/20 hover:bg-primary/90 hover:shadow-2xl hover:-translate-y-1 transition-all duration-300"
          >
            Begin Your Journey
          </Link>

          {sessionId ? (
            <Link
              href={`/session/${sessionId}`}
              className="inline-flex h-12 items-center justify-center rounded-full border-2 border-primary/20 bg-white/50 backdrop-blur-sm px-9 text-sm font-medium text-primary shadow-sm hover:bg-white/80 hover:border-primary/40 transition-all duration-300"
            >
              Resume Session
            </Link>
          ) : (
            <Link
              href="/store"
              className="inline-flex h-12 items-center justify-center rounded-full border-2 border-primary/20 bg-white/50 backdrop-blur-sm px-9 text-sm font-medium text-primary shadow-sm hover:bg-white/80 hover:border-primary/40 transition-all duration-300"
            >
              Browse Gift Shop
            </Link>
          )}
        </div>
      </motion.div>
    </div>
  );
}
