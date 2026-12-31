import { useState, useEffect } from 'react';
import { useRoute, useLocation, useSearch } from 'wouter';
import { motion, type Variants } from 'framer-motion';
import { useGetSession, getGetSessionQueryKey } from '@workspace/api-client-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLocalSession } from '@/hooks/use-local-session';
import { useCart } from '@/hooks/use-cart';
import { CartDrawer } from '@/components/cart-drawer';
import { Loader2, CheckCircle2, Sparkles, Gift, ShoppingCart, Plus, Check } from 'lucide-react';

interface GiftProduct {
  id: string;
  name: string;
  image: string;
  price: string | number | null;
  url: string;
  blurb?: string | null;
}

interface OrderStatus {
  status: string;
  productName?: string;
}

function getRoleKey(sessionId: string) {
  return `bwsid_role_${sessionId}`;
}

export default function Results() {
  const [match, params] = useRoute('/session/:id/results');
  const [, setLocation] = useLocation();
  const { clearSession } = useLocalSession();

  const sessionId = params?.id || '';

  // Determine the current user's partner role for their own basket
  const [partnerRole, setPartnerRole] = useState<'partner1' | 'partner2' | null>(null);
  useEffect(() => {
    if (!sessionId) return;
    const stored = localStorage.getItem(getRoleKey(sessionId));
    if (stored === 'partner1' || stored === 'partner2') setPartnerRole(stored);
  }, [sessionId]);

  const { data: session, isLoading } = useGetSession(sessionId, {
    query: { enabled: !!sessionId, queryKey: getGetSessionQueryKey(sessionId) }
  });

  const myName = partnerRole === 'partner1' ? session?.partner1Name : session?.partner2Name;

  // Per-partner cart
  const cart = useCart(sessionId, partnerRole ?? undefined);
  const [cartOpen, setCartOpen] = useState(false);

  const [waitlistName, setWaitlistName] = useState('');
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistLoading, setWaitlistLoading] = useState(false);
  const [waitlistDone, setWaitlistDone] = useState(false);
  const [waitlistError, setWaitlistError] = useState('');

  const [gifts, setGifts] = useState<GiftProduct[]>([]);
  const [giftsLoading, setGiftsLoading] = useState(false);

  const search = useSearch();
  const searchParams = new URLSearchParams(search);
  const checkoutState = searchParams.get('checkout');
  const checkoutSessionId = searchParams.get('checkout_session_id');
  const [orderStatus, setOrderStatus] = useState<OrderStatus | null>(null);

  // After a successful checkout, clear this partner's cart
  useEffect(() => {
    if (checkoutState === 'success') {
      cart.clearCart();
    }
  }, [checkoutState]); // eslint-disable-line react-hooks/exhaustive-deps

  const showGiftsSection = waitlistDone || !!checkoutState;

  useEffect(() => {
    if (!showGiftsSection) return;
    setGiftsLoading(true);
    fetch('/api/gifts')
      .then(res => (res.ok ? res.json() : { gifts: [] }))
      .then(data => setGifts(data.gifts || []))
      .catch(() => setGifts([]))
      .finally(() => setGiftsLoading(false));
  }, [showGiftsSection]);

  useEffect(() => {
    if (checkoutState !== 'success' || !checkoutSessionId) return;

    let cancelled = false;
    let attempts = 0;

    const poll = async () => {
      attempts += 1;
      try {
        const res = await fetch(`/api/orders?checkoutSessionId=${encodeURIComponent(checkoutSessionId)}`);
        if (res.ok) {
          const order = await res.json();
          if (cancelled) return;
          setOrderStatus({ status: order.status, productName: order.productName });
          if (['fulfilled', 'received', 'fulfillment_failed'].includes(order.status) || attempts >= 10) return;
        }
      } catch {
        // ignore, retry below
      }
      if (!cancelled && attempts < 10) setTimeout(poll, 2000);
    };

    poll();
    return () => { cancelled = true; };
  }, [checkoutState, checkoutSessionId]);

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

  const handleWaitlistSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaitlistError('');
    if (!waitlistName.trim() || !waitlistEmail.trim()) {
      setWaitlistError('Please enter your name and email.');
      return;
    }
    setWaitlistLoading(true);
    try {
      const res = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: waitlistName.trim(), email: waitlistEmail.trim() }),
      });
      if (!res.ok) throw new Error('Something went wrong. Please try again.');
      setWaitlistDone(true);
    } catch (err: any) {
      setWaitlistError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setWaitlistLoading(false);
    }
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
      <div className="absolute top-0 inset-x-0 h-96 bg-gradient-to-b from-primary/5 to-transparent pointer-events-none" />

      {/* Cart drawer */}
      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        cart={cart}
        sessionId={sessionId}
        partnerName={myName}
      />

      {/* Floating cart button */}
      {showGiftsSection && (
        <button
          onClick={() => setCartOpen(true)}
          className="fixed top-4 right-4 z-30 flex items-center gap-2 bg-white border border-primary/20 rounded-full shadow-lg px-4 py-2.5 hover:shadow-xl hover:border-primary/40 transition-all duration-200 group"
          aria-label="Open basket"
        >
          <ShoppingCart className="h-5 w-5 text-primary" />
          {cart.totalItems > 0 && (
            <span className="bg-primary text-primary-foreground text-xs font-bold rounded-full min-w-[20px] h-5 flex items-center justify-center px-1.5">
              {cart.totalItems}
            </span>
          )}
          {cart.totalItems > 0 && (
            <span className="text-sm font-medium text-foreground/70 group-hover:text-foreground transition-colors">
              {cart.subtotalStr}
            </span>
          )}
        </button>
      )}

      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="show"
        className="max-w-5xl mx-auto space-y-16 relative z-10"
      >

        <motion.header variants={itemVariants} className="text-center mb-20">
          <span className="text-primary font-semibold tracking-widest text-sm uppercase mb-6 block">Your Reflection</span>
          <h1 className="text-5xl md:text-7xl font-serif text-foreground mb-6">Your Story, <br /><span className="italic text-primary">Woven Together</span></h1>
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
            {analysis.connectionSuggestions.map((s: string, i: number) => (
              <div key={i} className="flex gap-6 items-start bg-white/60 backdrop-blur p-6 rounded-2xl border border-primary/10 shadow-sm hover:shadow-md transition-shadow">
                <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0 font-serif text-2xl mt-1">
                  {i + 1}
                </div>
                <p className="text-lg text-foreground/90 leading-relaxed pt-2">{s}</p>
              </div>
            ))}
          </motion.div>
        </div>

        {/* Card Game Promo + Waitlist */}
        <motion.div variants={itemVariants}>
          <div className="relative rounded-[2rem] overflow-hidden border border-primary/20 bg-gradient-to-br from-[#2C2C2C] to-[#1a1a1a] shadow-2xl">
            <div className="absolute -top-20 -right-20 w-64 h-64 bg-primary/20 rounded-full blur-[80px] pointer-events-none" />
            <div className="absolute -bottom-20 -left-20 w-64 h-64 bg-primary/10 rounded-full blur-[80px] pointer-events-none" />

            <div className="relative z-10 p-10 md:p-14">
              <div className="flex items-center gap-3 mb-6">
                <Sparkles className="h-5 w-5 text-primary" />
                <span className="text-xs font-bold tracking-[0.3em] text-primary uppercase">Coming Soon</span>
              </div>

              <h2 className="font-serif text-4xl md:text-5xl text-white mb-4 leading-tight">
                Before We Say I Do —<br />
                <span className="italic text-primary">The Full Card Game</span>
              </h2>

              <p className="text-white/70 text-lg leading-relaxed max-w-2xl mb-10">
                The digital experience is just the beginning. The full physical card game brings 200+ beautifully designed conversation cards, guided date night prompts, and keepsake question packs — everything you need to keep the conversation going long after the wedding.
              </p>

              {waitlistDone ? (
                <div className="flex items-center gap-4 bg-primary/15 border border-primary/30 rounded-2xl px-8 py-6 max-w-md">
                  <CheckCircle2 className="h-7 w-7 text-primary shrink-0" />
                  <div>
                    <p className="text-white font-semibold text-lg">You're on the list!</p>
                    <p className="text-white/60 text-sm mt-1">We'll reach out as soon as the game is ready.</p>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleWaitlistSubmit} className="max-w-md space-y-4">
                  <p className="text-white/50 text-sm font-semibold tracking-widest uppercase mb-2">Join the waitlist</p>
                  <Input
                    placeholder="Your name"
                    value={waitlistName}
                    onChange={e => setWaitlistName(e.target.value)}
                    className="bg-white/10 border-white/20 text-white placeholder:text-white/40 focus-visible:ring-primary h-12 rounded-xl"
                  />
                  <Input
                    type="email"
                    placeholder="Your email address"
                    value={waitlistEmail}
                    onChange={e => setWaitlistEmail(e.target.value)}
                    className="bg-white/10 border-white/20 text-white placeholder:text-white/40 focus-visible:ring-primary h-12 rounded-xl"
                  />
                  {waitlistError && (
                    <p className="text-red-400 text-sm">{waitlistError}</p>
                  )}
                  <Button
                    type="submit"
                    disabled={waitlistLoading}
                    className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold tracking-wide hover:bg-primary/90 shadow-lg shadow-primary/20"
                  >
                    {waitlistLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Reserve My Spot'}
                  </Button>
                </form>
              )}
            </div>
          </div>
        </motion.div>

        {showGiftsSection && (giftsLoading || gifts.length > 0 || checkoutState) && (
          <motion.div variants={itemVariants}>
            <div className="text-center mb-10">
              <div className="flex items-center justify-center gap-3 mb-4">
                <Gift className="h-5 w-5 text-primary" />
                <span className="text-xs font-bold tracking-[0.3em] text-primary uppercase">A Little Something</span>
              </div>
              <h3 className="font-serif text-3xl md:text-4xl text-foreground">Gift Ideas for You Two</h3>
              {myName && (
                <p className="text-sm text-muted-foreground mt-2">
                  Each partner has their own basket — shop independently, checkout separately.
                </p>
              )}
            </div>

            {checkoutState && (
              <div className="max-w-xl mx-auto mb-8">
                {checkoutState === 'cancelled' && (
                  <p className="text-center text-muted-foreground text-sm">Checkout was cancelled — no charge was made.</p>
                )}
                {checkoutState === 'success' && (
                  <div className="flex items-center gap-4 bg-primary/10 border border-primary/30 rounded-2xl px-6 py-5">
                    {!orderStatus || orderStatus.status === 'pending' || orderStatus.status === 'paid' ? (
                      <Loader2 className="h-6 w-6 animate-spin text-primary shrink-0" />
                    ) : (
                      <CheckCircle2 className="h-6 w-6 text-primary shrink-0" />
                    )}
                    <div>
                      {(!orderStatus || orderStatus.status === 'pending' || orderStatus.status === 'paid') && (
                        <p className="text-foreground font-medium">Payment received — placing your order with our gift supplier...</p>
                      )}
                      {orderStatus?.status === 'fulfilled' && (
                        <p className="text-foreground font-medium">Your gift is ordered! It'll ship directly to the address you provided.</p>
                      )}
                      {orderStatus?.status === 'received' && (
                        <p className="text-foreground font-medium">Payment received — your order is in and we're preparing it.</p>
                      )}
                      {orderStatus?.status === 'fulfillment_failed' && (
                        <p className="text-foreground font-medium">Payment succeeded, but we hit a snag placing the order. We'll follow up by email to sort it out.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {giftsLoading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {gifts.map(gift => {
                  const inCart = cart.hasItem(gift.id);
                  const qty = cart.getQuantity(gift.id);
                  return (
                    <Card key={gift.id} className="h-full overflow-hidden bg-white/90 border border-primary/10 shadow-sm hover:shadow-lg transition-shadow flex flex-col">
                      <a href={`/store/products/${gift.id}`} className="block group">
                        {gift.image && (
                          <div className="aspect-square w-full overflow-hidden bg-muted">
                            <img
                              src={gift.image}
                              alt={gift.name}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          </div>
                        )}
                      </a>
                      <div className="p-5 flex flex-col flex-1">
                        <h4 className="font-serif text-lg text-foreground mb-1 line-clamp-2">{gift.name}</h4>
                        {gift.blurb && (
                          <p className="text-sm text-muted-foreground mb-2 line-clamp-2">{gift.blurb}</p>
                        )}
                        {gift.price && (
                          <p className="text-primary font-semibold mb-4">${gift.price}</p>
                        )}

                        {inCart ? (
                          <div className="mt-auto flex items-center gap-2">
                            <div className="flex items-center gap-1 border border-primary/30 rounded-xl overflow-hidden">
                              <button
                                onClick={() => cart.updateQuantity(gift.id, qty - 1)}
                                className="px-3 py-2 hover:bg-primary/10 text-primary font-bold transition-colors"
                                aria-label="Decrease"
                              >−</button>
                              <span className="px-2 text-sm font-semibold text-foreground min-w-[1.5rem] text-center">{qty}</span>
                              <button
                                onClick={() => cart.updateQuantity(gift.id, qty + 1)}
                                className="px-3 py-2 hover:bg-primary/10 text-primary font-bold transition-colors"
                                aria-label="Increase"
                              >+</button>
                            </div>
                            <Button
                              onClick={() => setCartOpen(true)}
                              variant="outline"
                              className="flex-1 rounded-xl border-primary/30 text-primary hover:bg-primary/5"
                            >
                              <Check className="h-4 w-4 mr-1.5" />
                              In Basket
                            </Button>
                          </div>
                        ) : (
                          <Button
                            onClick={() => { cart.addItem(gift); setCartOpen(true); }}
                            className="mt-auto w-full rounded-xl bg-primary text-primary-foreground font-semibold hover:bg-primary/90"
                          >
                            <Plus className="h-4 w-4 mr-2" />
                            Add to Basket
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}

        <motion.div variants={itemVariants} className="pt-8 pb-10 text-center flex flex-col items-center">
          <p className="font-serif text-2xl text-primary mb-8 italic">May your journey be beautiful.</p>
          <Button onClick={handleStartOver} variant="outline" className="w-full sm:w-auto h-14 px-10 text-lg rounded-full">
            Start a New Journey
          </Button>
        </motion.div>

      </motion.div>
    </div>
  );
}
