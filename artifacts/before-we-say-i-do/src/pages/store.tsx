import { useState, useEffect } from 'react';
import { Link, useSearch, useLocation } from 'wouter';
import { Helmet } from 'react-helmet-async';
import { motion } from 'framer-motion';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useCart } from '@/hooks/use-cart';
import { CartDrawer } from '@/components/cart-drawer';
import { Loader2, CheckCircle2, ArrowLeft, ShoppingCart, Plus, Check } from 'lucide-react';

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

export default function Store() {
  const [gifts, setGifts] = useState<GiftProduct[]>([]);
  const [giftsLoading, setGiftsLoading] = useState(true);

  const cart = useCart(); // standalone cart — no session/partner binding
  const [cartOpen, setCartOpen] = useState(false);

  const search = useSearch();
  const searchParams = new URLSearchParams(search);
  const checkoutState = searchParams.get('checkout');
  const checkoutSessionId = searchParams.get('checkout_session_id');
  const [orderStatus, setOrderStatus] = useState<OrderStatus | null>(null);

  // After a successful checkout, clear the standalone cart
  useEffect(() => {
    if (checkoutState === 'success') {
      cart.clearCart();
    }
  }, [checkoutState]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    fetch('/api/gifts')
      .then(res => (res.ok ? res.json() : { gifts: [] }))
      .then(data => setGifts(data.gifts || []))
      .catch(() => setGifts([]))
      .finally(() => setGiftsLoading(false));
  }, []);

  useEffect(() => {
    if (checkoutState !== 'success' || !checkoutSessionId) return;
    const poll = setInterval(() => {
      fetch(`/api/orders?checkoutSessionId=${checkoutSessionId}`)
        .then(res => (res.ok ? res.json() : null))
        .then(data => {
          if (!data) return;
          setOrderStatus({ status: data.status, productName: data.productName });
          if (['fulfilled', 'received', 'fulfillment_failed'].includes(data.status)) {
            clearInterval(poll);
          }
        })
        .catch(() => {});
    }, 2000);
    return () => clearInterval(poll);
  }, [checkoutState, checkoutSessionId]);

  return (
    <div className="min-h-screen bg-background px-4 py-10">

      <Helmet>
        <title>Gifts for Engaged Couples | Before We Say I Do</title>
        <link rel="canonical" href={`${window.location.origin}/store`} />
      </Helmet>

      {/* Cart drawer */}
      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        cart={cart}
      />

      {/* Floating cart button */}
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

      <div className="max-w-5xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7 }}
        >
          <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary transition-colors mb-8">
            <ArrowLeft className="h-4 w-4" />
            Back to home
          </Link>

          <div className="text-center mb-10">
            <span className="text-primary font-semibold tracking-[0.3em] text-xs uppercase mb-3 block">
              Gift Shop
            </span>
            <h1 className="text-4xl md:text-5xl font-serif text-foreground mb-3">
              Celebrate Your <span className="text-primary italic">Love</span>
            </h1>
            <p className="text-muted-foreground text-base max-w-md mx-auto">
              Thoughtful gifts for the journey ahead — shipped straight to your door.
            </p>
          </div>

          {checkoutState === 'success' && (
            <div className="flex items-center gap-4 bg-primary/10 border border-primary/30 rounded-2xl px-6 py-5 mb-8 max-w-xl mx-auto">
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
                  <p className="text-foreground font-medium">Your gift is on its way! It'll ship directly to the address you provided.</p>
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

          {checkoutState === 'cancelled' && (
            <div className="text-center text-muted-foreground text-sm mb-8">
              Checkout was cancelled — no charge was made.
            </div>
          )}

          {giftsLoading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : gifts.length === 0 ? (
            <p className="text-center text-muted-foreground py-20">No gifts available right now. Check back soon.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {gifts.map(gift => {
                const inCart = cart.hasItem(gift.id);
                const qty = cart.getQuantity(gift.id);
                return (
                  <Card key={gift.id} className="overflow-hidden bg-white/90 border border-primary/10 shadow-sm hover:shadow-lg transition-shadow flex flex-col">
                    <Link href={`/store/products/${gift.id}`} className="block group">
                      {gift.image && (
                        <div className="aspect-square w-full overflow-hidden bg-muted">
                          <img
                            src={gift.image}
                            alt={gift.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        </div>
                      )}
                    </Link>
                    <div className="p-5 flex flex-col flex-1">
                      <h3 className="font-serif text-lg text-foreground mb-1 line-clamp-2">{gift.name}</h3>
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

          <div className="text-center mt-14">
            <p className="font-serif text-xl text-primary italic mb-4">Ready to begin your journey together?</p>
            <Link
              href="/setup"
              className="inline-flex h-12 items-center justify-center rounded-full bg-primary px-9 text-sm font-medium tracking-wide text-primary-foreground shadow-xl shadow-primary/20 hover:bg-primary/90 hover:-translate-y-1 transition-all duration-300"
            >
              Start the Game
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
