import { useEffect, useRef } from 'react';
import { useRoute, useLocation } from 'wouter';
import { motion } from 'framer-motion';
import { useAnalyzeSession } from '@workspace/api-client-react';
import { useToast } from '@/hooks/use-toast';

export default function Analyzing() {
  const [match, params] = useRoute('/session/:id/analyzing');
  const [, setLocation] = useLocation();
  const analyzeMutation = useAnalyzeSession();
  const { toast } = useToast();
  const hasStarted = useRef(false);

  useEffect(() => {
    if (!params?.id || hasStarted.current) return;
    hasStarted.current = true;

    // Minimum delay for aesthetic experience
    const minDelay = new Promise(resolve => setTimeout(resolve, 3000));
    
    Promise.all([
      analyzeMutation.mutateAsync({ id: params.id }),
      minDelay
    ])
      .then(() => {
        setLocation(`/session/${params.id}/results`);
      })
      .catch((err) => {
        toast({ title: "Analysis Failed", description: err.message || "An error occurred.", variant: "destructive" });
        setLocation(`/session/${params.id}`);
      });
  }, [params?.id, setLocation, analyzeMutation, toast]);

  return (
     <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 relative overflow-hidden">
       {/* Ambient pulsing background */}
       <motion.div 
         animate={{ scale: [1, 1.1, 1], opacity: [0.1, 0.2, 0.1] }}
         transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
         className="absolute w-[80vw] h-[80vw] max-w-2xl max-h-2xl bg-primary rounded-full blur-[150px] z-0"
       />

       <div className="text-center max-w-md z-10">
         <div className="relative w-32 h-32 mx-auto mb-10 flex items-center justify-center">
            {/* Elegant spinning rings */}
            <div className="absolute inset-0 rounded-full border-t-2 border-l-2 border-primary animate-[spin_3s_linear_infinite]"></div>
            <div className="absolute inset-3 rounded-full border-r-2 border-b-2 border-primary/60 animate-[spin_2s_linear_infinite_reverse]"></div>
            <div className="absolute inset-6 rounded-full border-t-2 border-primary/30 animate-[spin_4s_linear_infinite]"></div>
            <div className="w-2 h-2 bg-primary rounded-full animate-pulse"></div>
         </div>
         
         <motion.div
           initial={{ opacity: 0, y: 10 }}
           animate={{ opacity: 1, y: 0 }}
           transition={{ delay: 0.5, duration: 1 }}
         >
           <h2 className="text-4xl font-serif text-foreground mb-6">Weaving Your Story</h2>
           <p className="text-muted-foreground text-xl leading-relaxed font-sans">
             Our AI is carefully reading your reflections to discover the unique patterns and beautiful harmony of your connection.
           </p>
         </motion.div>
       </div>
     </div>
  );
}
