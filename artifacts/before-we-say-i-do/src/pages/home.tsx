import { Link } from "wouter";
import { motion } from "framer-motion";
import { useLocalSession } from "@/hooks/use-local-session";

export default function Home() {
  const { sessionId, isLoaded } = useLocalSession();

  if (!isLoaded) return null;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 relative overflow-hidden bg-background">
      {/* Decorative image background */}
      <div 
        className="absolute inset-0 z-0 opacity-[0.15] mix-blend-multiply"
        style={{
          backgroundImage: `url(${import.meta.env.BASE_URL}images/hero-bg.png)`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      />
      
      {/* Soft gradient overlays */}
      <div className="absolute top-[-20%] left-[-10%] w-[60%] h-[60%] bg-primary/5 rounded-full blur-[120px] z-0" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[60%] h-[60%] bg-primary/10 rounded-full blur-[150px] z-0" />
      
      <motion.div 
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1, ease: "easeOut" }}
        className="max-w-3xl text-center z-10 relative"
      >
        <motion.span 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5, duration: 1 }}
          className="text-primary font-semibold tracking-[0.3em] text-sm uppercase mb-8 block"
        >
          A Premarital Journey
        </motion.span>
        
        <h1 className="text-6xl md:text-8xl font-serif text-foreground mb-10 leading-[1.1]">
          Before We <br/>
          <span className="text-primary italic font-serif relative">
            Say I Do
            <svg className="absolute -bottom-2 left-0 w-full h-3 text-primary/30" viewBox="0 0 100 20" preserveAspectRatio="none">
              <path d="M0,10 Q50,20 100,10" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
          </span>
        </h1>
        
        <p className="text-muted-foreground text-xl md:text-2xl mb-14 leading-relaxed font-sans max-w-2xl mx-auto text-balance">
          Fifty-two meaningful questions to deepen your connection, align your visions, and build a beautiful foundation for a lifetime of love.
        </p>
        
        <div className="flex flex-col sm:flex-row gap-6 justify-center items-center">
          <Link href="/setup" className="inline-flex h-16 items-center justify-center rounded-full bg-primary px-10 text-lg font-medium tracking-wide text-primary-foreground shadow-xl shadow-primary/20 hover:bg-primary/90 hover:shadow-2xl hover:-translate-y-1 transition-all duration-300">
            Begin Your Journey
          </Link>
          
          {sessionId && (
            <Link href={`/session/${sessionId}`} className="inline-flex h-16 items-center justify-center rounded-full border-2 border-primary/20 bg-white/50 backdrop-blur-sm px-10 text-lg font-medium text-primary shadow-sm hover:bg-white/80 hover:border-primary/40 transition-all duration-300">
              Resume Session
            </Link>
          )}
        </div>
      </motion.div>
    </div>
  );
}
