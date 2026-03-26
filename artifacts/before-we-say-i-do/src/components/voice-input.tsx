import React, { useState, useEffect } from 'react';
import { Mic, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface VoiceInputProps {
  onTranscription: (text: string) => void;
  className?: string;
}

export function VoiceInput({ onTranscription, className }: VoiceInputProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [recognition, setRecognition] = useState<any>(null);
  const [support, setSupport] = useState(true);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        const rec = new SpeechRecognition();
        rec.continuous = true;
        rec.interimResults = true;
        
        rec.onresult = (event: any) => {
          let finalTranscript = '';
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) {
              finalTranscript += event.results[i][0].transcript;
            }
          }
          if (finalTranscript) {
            onTranscription(finalTranscript.trim());
          }
        };
        
        rec.onerror = (event: any) => {
          console.error('Speech recognition error', event.error);
          setIsRecording(false);
        };
        
        rec.onend = () => {
          setIsRecording(false);
        };
        
        setRecognition(rec);
      } else {
        setSupport(false);
      }
    }
  }, [onTranscription]);

  if (!support) return null;

  const toggleRecording = () => {
    if (isRecording) {
      recognition?.stop();
      setIsRecording(false);
    } else {
      recognition?.start();
      setIsRecording(true);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      className={cn(
        "rounded-full transition-all duration-500",
        isRecording 
          ? "border-red-400 text-red-500 bg-red-50 hover:bg-red-100 hover:text-red-600 shadow-[0_0_20px_rgba(239,68,68,0.2)]" 
          : "border-primary/20 text-primary hover:bg-primary/10 hover:border-primary/40",
        className
      )}
      onClick={toggleRecording}
      title={isRecording ? "Stop recording" : "Start voice dictation"}
    >
      {isRecording ? <Square className="h-4 w-4 fill-current animate-pulse" /> : <Mic className="h-4 w-4" />}
    </Button>
  );
}
