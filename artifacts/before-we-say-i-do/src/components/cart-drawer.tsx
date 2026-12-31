import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ShoppingBag, Minus, Plus, Trash2, Loader2, ShoppingCart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { UseCartReturn } from '@/hooks/use-cart';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  cart: UseCartReturn;
  sessionId?: string;
  partnerName?: string;
  /** Called after a successful redirect to Stripe (so the page can save state) */
  onCheckoutStart?: () => void;
}

// Must match SHIPPING_COUNTRIES in the API.
const COUNTRIES = [
  ['US', 'United States'],
  ['GB', 'United Kingdom'],
  ['CA', 'Canada'],
  ['AU', 'Australia'],
  ['NZ', 'New Zealand'],
  ['IE', 'Ireland'],
] as const;

export function CartDrawer({ open, onClose, cart, sessionId, partnerName, onCheckoutStart }: CartDrawerProps) {
  const [checkingOut, setCheckingOut] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  // Delivery is priced per country, so it is chosen before payment.
  const [country, setCountry] = useState('US');

  const handleCheckout = async () => {
    if (cart.items.length === 0) return;
    setCheckoutError('');
    setCheckingOut(true);
    try {
      const res = await fetch('/api/cart/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sessionId || null,
          country,
          items: cart.items.map(i => ({ sku: i.id, quantity: i.quantity })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not start checkout. Please try again.');
      }
      onCheckoutStart?.();
      window.location.href = data.url;
    } catch (err: any) {
      setCheckoutError(err.message || 'Could not start checkout. Please try again.');
      setCheckingOut(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm"
            onClick={onClose}
          />

          {/* Drawer panel */}
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}
            className="fixed right-0 top-0 bottom-0 z-50 w-full max-w-sm bg-white shadow-2xl flex flex-col"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-primary/10">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-5 w-5 text-primary" />
                <h2 className="font-serif text-xl text-foreground">
                  {partnerName ? `${partnerName}'s Basket` : 'Your Basket'}
                </h2>
                {cart.totalItems > 0 && (
                  <span className="bg-primary text-primary-foreground text-xs font-bold rounded-full px-2 py-0.5 ml-1">
                    {cart.totalItems}
                  </span>
                )}
              </div>
              <button
                onClick={onClose}
                className="p-1.5 rounded-full hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                aria-label="Close basket"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Items */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {cart.items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center gap-4 py-16">
                  <div className="w-16 h-16 rounded-full bg-primary/8 flex items-center justify-center">
                    <ShoppingBag className="h-7 w-7 text-primary/40" />
                  </div>
                  <div>
                    <p className="font-serif text-lg text-foreground/80">Your basket is empty</p>
                    <p className="text-sm text-muted-foreground mt-1">Browse gifts below and add them here</p>
                  </div>
                </div>
              ) : (
                <AnimatePresence initial={false}>
                  {cart.items.map(item => (
                    <motion.div
                      key={item.id}
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: 40, height: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0 }}
                      transition={{ duration: 0.2 }}
                      className="flex gap-3 bg-muted/30 rounded-2xl p-3 border border-primary/8"
                    >
                      {item.image && (
                        <div className="w-16 h-16 rounded-xl overflow-hidden bg-muted shrink-0">
                          <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground line-clamp-2 leading-snug">{item.name}</p>
                        <p className="text-primary font-semibold text-sm mt-0.5">{item.priceStr}</p>
                        <div className="flex items-center gap-2 mt-2">
                          <button
                            onClick={() => cart.updateQuantity(item.id, item.quantity - 1)}
                            className="w-6 h-6 rounded-full border border-primary/20 flex items-center justify-center hover:bg-primary/10 transition-colors text-primary"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="text-sm font-semibold text-foreground w-5 text-center">{item.quantity}</span>
                          <button
                            onClick={() => cart.updateQuantity(item.id, item.quantity + 1)}
                            className="w-6 h-6 rounded-full border border-primary/20 flex items-center justify-center hover:bg-primary/10 transition-colors text-primary"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => cart.removeItem(item.id)}
                            className="ml-auto p-1 rounded hover:bg-red-50 text-muted-foreground hover:text-red-500 transition-colors"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              )}
            </div>

            {/* Footer */}
            {cart.items.length > 0 && (
              <div className="px-5 py-4 border-t border-primary/10 bg-white space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground font-medium">Subtotal</span>
                  <span className="text-lg font-bold text-foreground">{cart.subtotalStr}</span>
                </div>
                <label className="flex items-center justify-between text-sm text-muted-foreground font-medium">
                  Deliver to
                  <select
                    value={country}
                    onChange={e => setCountry(e.target.value)}
                    className="rounded-lg border border-primary/20 bg-white px-2 py-1 text-foreground"
                  >
                    {COUNTRIES.map(([code, label]) => (
                      <option key={code} value={code}>{label}</option>
                    ))}
                  </select>
                </label>
                <p className="text-xs text-muted-foreground">Delivery is added at checkout</p>
                {checkoutError && (
                  <p className="text-sm text-red-500">{checkoutError}</p>
                )}
                <Button
                  onClick={handleCheckout}
                  disabled={checkingOut}
                  className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold text-base hover:bg-primary/90 shadow-lg shadow-primary/20"
                >
                  {checkingOut ? (
                    <><Loader2 className="h-4 w-4 animate-spin mr-2" /> Processing…</>
                  ) : (
                    <>Checkout · {cart.subtotalStr}</>
                  )}
                </Button>
                <button
                  onClick={() => { cart.clearCart(); }}
                  className="w-full text-xs text-muted-foreground hover:text-red-500 transition-colors py-1"
                >
                  Clear basket
                </button>
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
