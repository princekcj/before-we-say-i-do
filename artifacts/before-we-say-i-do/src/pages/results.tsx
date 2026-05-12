import { useRoute, useLocation, Link } from 'wouter';
import { motion, type Variants } from 'framer-motion';
import { useGetSession, getGetSessionQueryKey } from '@workspace/api-client-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useLocalSession } from '@/hooks/use-local-session';
import { Loader2 } from 'lucide-react';

export default function Results() {
  const [match, params] = useRoute('/session/:id/results');
  const [, setLocation] = useLocation();
  const { clearSession } = useLocalSession();
  
  const { data: session, isLoading } = useGetSession(params?.id || '', {
    query: { enabled: !!params?.id, queryKey: getGetSessionQueryKey(params?.id || '') }
  });

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-background text-primary"><Loader2 className="h-8 w-8 animate-spin" /></div>;
  }

  if (!session || !session.analysis) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background p-6 text-center">
        <h2 className="text-2xl font-serif mb-4">Results not ready yet</h2>
        <p className="text-muted-foreground mb-6">The analysis hasn't finished. Try generating it again.</p>
        <Button onClick={() => setLocation(`/session/${params?.id}/analyzing`)}>Generate Results</Button>
      </div>
    );
  }

  const analysis = session.analysis;

  const handleStartOver = () => {
    clearSession();
    setLocation('/');
  };

  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: { staggerChildren: 0.2, delayChildren: 0.3 }
    }
  };

  const itemVariants: Variants = {
    hidden: { opacity: 0, y: 30 },
    show: { opacity: 1, y: 0, transition: { duration: 0.8, ease: "easeOut" } }
  };

  return (
    <div className="min-h-screen bg-background py-16 px-4 md:px-8 relative">
      {/* Decorative */}
      <div className="absolute top-0 inset-x-0 h-96 bg-gradient-to-b from-primary/5 to-transparent pointer-events-none" />

      <motion.div 
        variants={containerVariants}
        initial="hidden"
        animate="show"
        className="max-w-5xl mx-auto space-y-16 relative z-10"
      >
        
        <motion.header variants={itemVariants} className="text-center mb-20">
           <span className="text-primary font-semibold tracking-widest text-sm uppercase mb-6 block">Your Reflection</span>
           <h1 className="text-5xl md:text-7xl font-serif text-foreground mb-6">Your Story, <br/><span className="italic text-primary">Woven Together</span></h1>
        </motion.header>

        {/* Sentiment Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
           <motion.div variants={itemVariants} className="h-full">
             <Card className="h-full p-8 md:p-10 border-t-4 border-t-primary/40 bg-white/90">
               <h3 className="text-primary font-serif text-3xl mb-6 capitalize">{session.partner1Name}'s Voice</h3>
               <p className="text-foreground/90 text-lg leading-relaxed">{analysis.partner1Sentiment}</p>
             </Card>
           </motion.div>
           <motion.div variants={itemVariants} className="h-full">
             <Card className="h-full p-8 md:p-10 border-t-4 border-t-primary/40 bg-white/90">
               <h3 className="text-primary font-serif text-3xl mb-6 capitalize">{session.partner2Name}'s Voice</h3>
               <p className="text-foreground/90 text-lg leading-relaxed">{analysis.partner2Sentiment}</p>
             </Card>
           </motion.div>
        </div>

        {/* Couple Overall */}
        <motion.div variants={itemVariants}>
          <Card className="bg-primary text-primary-foreground p-10 md:p-16 text-center rounded-[2rem] shadow-2xl shadow-primary/20 border-none overflow-hidden relative">
             <div className="absolute inset-0 bg-[url('https://pixabay.com/get/g26498dc0734581e52158810ef72c71c802ad817cfce8a36e771fe8eb6cdf58f6ef76752f95f9c66e9c397af35d3850387009abb0444df93fd1bbfb36dbc1706a_1280.jpg')] opacity-10 mix-blend-overlay bg-cover bg-center"></div>
             <div className="relative z-10">
               <h3 className="font-serif text-4xl md:text-5xl mb-8 text-white">Your Unique Harmony</h3>
               <p className="text-xl md:text-2xl leading-relaxed text-white/95 font-serif max-w-3xl mx-auto">"{analysis.coupleSentiment}"</p>
             </div>
          </Card>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-12 pt-8">
          {/* Pop Culture */}
          <motion.div variants={itemVariants} className="lg:col-span-1">
            <Card className="h-full bg-card p-8 border-dashed border-2 border-primary/30 text-center flex flex-col justify-center">
               <span className="text-xs font-bold tracking-widest text-muted-foreground uppercase mb-4 block">Pop Culture Match</span>
               <h3 className="font-serif text-4xl text-primary mb-6 leading-tight">{analysis.popCultureCouple}</h3>
               <p className="text-foreground/80 text-base">{analysis.popCultureJustification}</p>
            </Card>
          </motion.div>

          {/* Suggestions */}
          <motion.div variants={itemVariants} className="lg:col-span-2 space-y-6">
             <h3 className="font-serif text-3xl text-foreground mb-8">Paths for Deepening Connection</h3>
             {analysis.connectionSuggestions.map((s, i) => (
               <div key={i} className="flex gap-6 items-start bg-white/60 backdrop-blur p-6 rounded-2xl border border-primary/10 shadow-sm hover:shadow-md transition-shadow">
                 <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0 font-serif text-2xl mt-1">
                   {i + 1}
                 </div>
                 <p className="text-lg text-foreground/90 leading-relaxed pt-2">{s}</p>
               </div>
             ))}
          </motion.div>
        </div>

        <motion.div variants={itemVariants} className="pt-20 pb-10 text-center flex flex-col items-center">
          <p className="font-serif text-2xl text-primary mb-8 italic">May your journey be beautiful.</p>
          <Button onClick={handleStartOver} variant="outline" className="w-full sm:w-auto h-14 px-10 text-lg rounded-full">
            Start a New Journey
          </Button>
        </motion.div>

      </motion.div>
    </div>
  )
}
