import { useState, useEffect } from 'react';
import { useRoute, Link } from 'wouter';
import { Helmet } from 'react-helmet-async';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useCart } from '@/hooks/use-cart';
import { CartDrawer } from '@/components/cart-drawer';
import { Loader2, ArrowLeft, ShoppingCart, Plus, Check, Minus, ExternalLink, Shield, Truck, RotateCcw } from 'lucide-react';

interface GiftProduct {
  id: string;
  name: string;
  image: string;
  price: string | number | null;
  url: string;
  blurb?: string | null;
}

const APP_NAME = 'Before We Say I Do';
const APP_DESC = 'A premium premarital conversation guide for couples.';
const FALLBACK_OG_IMAGE = '/favicon.svg';

function formatPrice(price: string | number | null | undefined): string {
  if (price == null) return '';
  const n = parseFloat(String(price).replace(/[^0-9.]/g, ''));
  return isNaN(n) ? '' : `$${n.toFixed(2)}`;
}

function buildJsonLd(gift: GiftProduct, url: string) {
  const price = parseFloat(String(gift.price).replace(/[^0-9.]/g, ''));
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: gift.name,
    image: gift.image ? [gift.image] : [],
    description: gift.blurb || `${gift.name} — a thoughtful gift for the journey ahead.`,
    url,
    offers: {
      '@type': 'Offer',
      priceCurrency: 'USD',
      price: isNaN(price) ? undefined : price.toFixed(2),
      availability: 'https://schema.org/InStock',
      seller: { '@type': 'Organization', name: APP_NAME },
    },
  });
}

export default function ProductPage() {
  const [match, params] = useRoute('/store/products/:sku');
  const sku = params?.sku || '';

  const [gift, setGift] = useState<GiftProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const cart = useCart();
  const [cartOpen, setCartOpen] = useState(false);
  const inCart = cart.hasItem(sku);
  const qty = cart.getQuantity(sku);

  const canonicalUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/store/products/${sku}`
    : `/store/products/${sku}`;

  useEffect(() => {
    if (!sku) return;
    setLoading(true);
    setNotFound(false);
    fetch(`/api/products/${encodeURIComponent(sku)}`)
      .then(res => {
        if (res.status === 404) { setNotFound(true); return null; }
        if (!res.ok) throw new Error('Failed to load product');
        return res.json();
      })
      .then(data => {
        if (data) setGift(data);
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [sku]);

  const pageTitle = gift ? `${gift.name} — ${APP_NAME}` : APP_NAME;
  const pageDesc = gift?.blurb || (gift ? `${gift.name} — a thoughtful gift for the journey ahead.` : APP_DESC);
  const pageImage = gift?.image || FALLBACK_OG_IMAGE;

  return (
    <>
      <Helmet>
        <title>{pageTitle}</title>
        <meta name="description" content={pageDesc} />
        <link rel="canonical" href={canonicalUrl} />

        {/* Open Graph */}
        <meta property="og:type" content="product" />
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={pageDesc} />
        <meta property="og:image" content={pageImage} />
        <meta property="og:url" content={canonicalUrl} />
        <meta property="og:site_name" content={APP_NAME} />
        {gift?.price && <meta property="product:price:amount" content={String(gift.price)} />}
        {gift?.price && <meta property="product:price:currency" content="USD" />}

        {/* Twitter Card */}
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={pageTitle} />
        <meta name="twitter:description" content={pageDesc} />
        <meta name="twitter:image" content={pageImage} />

        {/* JSON-LD */}
        {gift && (
          <script type="application/ld+json">
            {buildJsonLd(gift, canonicalUrl)}
          </script>
        )}
      </Helmet>

      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} cart={cart} />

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
          <span className="text-sm font-medium text-foreground/70 group-hover:text-foreground transition-colors hidden sm:block">
            {cart.subtotalStr}
          </span>
        )}
      </button>

      <div className="min-h-screen bg-background">
        <div className="max-w-6xl mx-auto px-4 py-10">
          {/* Breadcrumb */}
          <nav className="flex items-center gap-2 text-sm text-muted-foreground mb-8" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-primary transition-colors">Home</Link>
            <span>/</span>
            <Link href="/store" className="hover:text-primary transition-colors">Gift Shop</Link>
            {gift && (
              <>
                <span>/</span>
                <span className="text-foreground/80 line-clamp-1 max-w-[200px]">{gift.name}</span>
              </>
            )}
          </nav>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-32 gap-4">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="text-sm text-muted-foreground">Loading product…</p>
            </div>
          ) : notFound || !gift ? (
            <div className="flex flex-col items-center justify-center py-32 gap-4 text-center">
              <p className="text-xl font-serif text-foreground">Product not found</p>
              <p className="text-muted-foreground">This gift may no longer be available.</p>
              <Link href="/store">
                <Button variant="outline" className="mt-2 rounded-xl">
                  <ArrowLeft className="h-4 w-4 mr-2" />
                  Back to Gift Shop
                </Button>
              </Link>
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
            >
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16">
                {/* Product image */}
                <div className="space-y-4">
                  <div className="aspect-square rounded-3xl overflow-hidden bg-muted border border-primary/10 shadow-xl shadow-primary/5">
                    {gift.image ? (
                      <img
                        src={gift.image}
                        alt={gift.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-muted-foreground/30">
                        <ShoppingCart className="h-16 w-16" />
                      </div>
                    )}
                  </div>
                </div>

                {/* Product details */}
                <div className="flex flex-col">
                  <Badge className="self-start mb-4 bg-primary/10 text-primary border-primary/20 px-3 py-1 text-xs">
                    Gift Shop
                  </Badge>

                  <h1 className="font-serif text-3xl md:text-4xl text-foreground mb-3 leading-tight">
                    {gift.name}
                  </h1>

                  {gift.blurb && (
                    <p className="text-muted-foreground text-base leading-relaxed mb-6">
                      {gift.blurb}
                    </p>
                  )}

                  {gift.price && (
                    <p className="text-3xl font-bold text-primary mb-8">
                      {formatPrice(gift.price)}
                    </p>
                  )}

                  {/* Add to basket / quantity controls */}
                  <div className="mb-6">
                    {inCart ? (
                      <div className="flex items-center gap-3">
                        <div className="flex items-center border border-primary/30 rounded-2xl overflow-hidden">
                          <button
                            onClick={() => cart.updateQuantity(sku, qty - 1)}
                            className="px-4 py-3 hover:bg-primary/10 text-primary transition-colors"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="px-4 text-lg font-semibold text-foreground min-w-[3rem] text-center">
                            {qty}
                          </span>
                          <button
                            onClick={() => cart.updateQuantity(sku, qty + 1)}
                            className="px-4 py-3 hover:bg-primary/10 text-primary transition-colors"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                        <Button
                          onClick={() => setCartOpen(true)}
                          className="flex-1 h-12 rounded-2xl bg-primary text-primary-foreground font-semibold hover:bg-primary/90"
                        >
                          <Check className="h-4 w-4 mr-2" />
                          View Basket · {cart.subtotalStr}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        onClick={() => { cart.addItem(gift); setCartOpen(true); }}
                        className="w-full h-14 text-base rounded-2xl bg-primary text-primary-foreground font-semibold hover:bg-primary/90 shadow-lg shadow-primary/20"
                      >
                        <Plus className="h-5 w-5 mr-2" />
                        Add to Basket
                      </Button>
                    )}
                  </div>

                  {/* Trust signals */}
                  <div className="grid grid-cols-3 gap-3 mb-8">
                    <div className="flex flex-col items-center text-center gap-1.5 p-3 rounded-2xl bg-muted/40 border border-primary/8">
                      <Shield className="h-4 w-4 text-primary/60" />
                      <span className="text-xs text-muted-foreground leading-tight">Secure Checkout</span>
                    </div>
                    <div className="flex flex-col items-center text-center gap-1.5 p-3 rounded-2xl bg-muted/40 border border-primary/8">
                      <Truck className="h-4 w-4 text-primary/60" />
                      <span className="text-xs text-muted-foreground leading-tight">Ships to Your Door</span>
                    </div>
                    <div className="flex flex-col items-center text-center gap-1.5 p-3 rounded-2xl bg-muted/40 border border-primary/8">
                      <RotateCcw className="h-4 w-4 text-primary/60" />
                      <span className="text-xs text-muted-foreground leading-tight">Fulfillment Backed</span>
                    </div>
                  </div>

                  {/* External product link */}
                  {gift.url && (
                    <a
                      href={gift.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      View original product listing
                    </a>
                  )}
                </div>
              </div>

              {/* Back to shop */}
              <div className="mt-16 pt-8 border-t border-primary/10">
                <Link href="/store">
                  <Button variant="outline" className="rounded-xl">
                    <ArrowLeft className="h-4 w-4 mr-2" />
                    Back to Gift Shop
                  </Button>
                </Link>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </>
  );
}
