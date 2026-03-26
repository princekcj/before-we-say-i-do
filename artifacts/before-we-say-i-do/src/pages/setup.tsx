import { useState } from 'react';
import { useLocation } from 'wouter';
import { motion } from 'framer-motion';
import { useCreateSession } from '@workspace/api-client-react';
import { useLocalSession } from '@/hooks/use-local-session';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';

export default function Setup() {
  const [, setLocation] = useLocation();
  const { saveSession } = useLocalSession();
  const createSessionMutation = useCreateSession();
  const { toast } = useToast();
  
  const [partner1, setPartner1] = useState('');
  const [partner2, setPartner2] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partner1.trim() || !partner2.trim()) {
      toast({ title: "Names required", description: "Please enter both names to continue.", variant: "destructive" });
      return;
    }

    try {
      const session = await createSessionMutation.mutateAsync({
        data: { partner1Name: partner1.trim(), partner2Name: partner2.trim() }
      });
      saveSession(session.id);
      setLocation(`/session/${session.id}`);
    } catch (err: any) {
      toast({ title: "Failed to create session", description: err.message, variant: "destructive" });
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-background">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.6, ease: "easeOut" }}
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
                disabled={createSessionMutation.isPending}
              >
                {createSessionMutation.isPending ? "Preparing..." : "Start Our Conversation"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </motion.div>
    </div>
  );
}
