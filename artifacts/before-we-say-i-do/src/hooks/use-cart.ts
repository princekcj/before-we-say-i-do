/**
 * Per-partner shopping cart backed by localStorage.
 *
 * Cart key format:
 *   - Session-aware (results page):  bwsid_cart_<sessionId>_<partner>
 *   - Standalone (store page):       bwsid_cart_standalone
 *
 * This means each partner in a session has their own independent basket,
 * and the standalone store has its own separate cart.
 */

import { useState, useEffect, useCallback } from 'react';

export interface CartItem {
  id: string;        // CJ product SKU
  name: string;
  image: string;
  price: number;     // numeric sale price, e.g. 29.40
  priceStr: string;  // formatted for display, e.g. "$29.40"
  quantity: number;
  url: string;
  blurb?: string | null;
}

interface CartState {
  items: CartItem[];
}

function cartKey(sessionId?: string, partner?: string): string {
  if (sessionId && partner) return `bwsid_cart_${sessionId}_${partner}`;
  return 'bwsid_cart_standalone';
}

function parsePrice(price: string | number | null | undefined): number {
  if (price == null) return 0;
  const n = parseFloat(String(price).replace(/[^0-9.]/g, ''));
  return isNaN(n) ? 0 : n;
}

function loadCart(key: string): CartItem[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const state: CartState = JSON.parse(raw);
    return Array.isArray(state.items) ? state.items : [];
  } catch {
    return [];
  }
}

function saveCart(key: string, items: CartItem[]) {
  try {
    localStorage.setItem(key, JSON.stringify({ items }));
  } catch {}
}

export interface UseCartReturn {
  items: CartItem[];
  totalItems: number;
  subtotal: number;
  subtotalStr: string;
  addItem: (gift: { id: string; name: string; image: string; price: string | number | null; url: string; blurb?: string | null }) => void;
  removeItem: (sku: string) => void;
  updateQuantity: (sku: string, quantity: number) => void;
  clearCart: () => void;
  hasItem: (sku: string) => boolean;
  getQuantity: (sku: string) => number;
}

export function useCart(sessionId?: string, partner?: string): UseCartReturn {
  const key = cartKey(sessionId, partner);
  const [items, setItems] = useState<CartItem[]>(() => loadCart(key));

  // Re-sync if the key changes (e.g. partner role loads after mount)
  useEffect(() => {
    setItems(loadCart(key));
  }, [key]);

  const persist = useCallback((next: CartItem[]) => {
    setItems(next);
    saveCart(key, next);
  }, [key]);

  const addItem = useCallback((gift: { id: string; name: string; image: string; price: string | number | null; url: string; blurb?: string | null }) => {
    const price = parsePrice(gift.price);
    setItems(prev => {
      const existing = prev.find(i => i.id === gift.id);
      let next: CartItem[];
      if (existing) {
        next = prev.map(i => i.id === gift.id ? { ...i, quantity: i.quantity + 1 } : i);
      } else {
        next = [...prev, {
          id: gift.id,
          name: gift.name,
          image: gift.image,
          price,
          priceStr: `$${price.toFixed(2)}`,
          quantity: 1,
          url: gift.url,
          blurb: gift.blurb,
        }];
      }
      saveCart(key, next);
      return next;
    });
  }, [key]);

  const removeItem = useCallback((sku: string) => {
    setItems(prev => {
      const next = prev.filter(i => i.id !== sku);
      saveCart(key, next);
      return next;
    });
  }, [key]);

  const updateQuantity = useCallback((sku: string, quantity: number) => {
    if (quantity < 1) { removeItem(sku); return; }
    setItems(prev => {
      const next = prev.map(i => i.id === sku ? { ...i, quantity } : i);
      saveCart(key, next);
      return next;
    });
  }, [key, removeItem]);

  const clearCart = useCallback(() => {
    persist([]);
  }, [persist]);

  const hasItem = useCallback((sku: string) => items.some(i => i.id === sku), [items]);
  const getQuantity = useCallback((sku: string) => items.find(i => i.id === sku)?.quantity ?? 0, [items]);

  const totalItems = items.reduce((s, i) => s + i.quantity, 0);
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const subtotalStr = `$${subtotal.toFixed(2)}`;

  return { items, totalItems, subtotal, subtotalStr, addItem, removeItem, updateQuantity, clearCart, hasItem, getQuantity };
}
