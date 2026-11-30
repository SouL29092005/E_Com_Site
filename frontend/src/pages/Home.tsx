import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleCheck,
  Leaf,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  Truck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { Badge } from "@/components/ui/badges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import type { CartItem, CheckoutSessionResponse, OrderCreate, OrderResponse, Product } from "@/lib/types";

const CATEGORIES = ["All Works", "Ceramics & Vessels", "Tableware", "Ambient Lighting", "Sculptural Decor"];
const HERO_IMAGE = "https://images.unsplash.com/photo-1643569556871-91ec60671ed7?auto=format&fit=crop&w=1400&q=85";

const money = (amount: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);
const roundMoney = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100;

const readCart = (): CartItem[] => {
  try {
    return JSON.parse(localStorage.getItem("atelier-kin-cart") ?? "[]") as CartItem[];
  } catch {
    return [];
  }
};

async function fetchProducts(category: string, search: string, inStockOnly: boolean, sort: string) {
  const params = new URLSearchParams();
  if (category !== "All Works") params.set("category", category);
  if (search.trim()) params.set("search", search.trim());
  if (inStockOnly) params.set("in_stock_only", "true");
  if (sort !== "curated") params.set("sort", sort);
  return apiGet<Product[]>(`/products${params.toString() ? `?${params.toString()}` : ""}`);
}

function ProductCard({ product, index, onDetails, onAdd }: {
  product: Product;
  index: number;
  onDetails: (product: Product) => void;
  onAdd: (product: Product) => void;
}) {
  return (
    <article
      className={`group flex flex-col animate-fade-up ${index % 3 === 1 ? "lg:mt-16" : ""}`}
      style={{ animationDelay: `${Math.min(index * 60, 360)}ms` }}
      data-testid={`product-card-${product.id}`}
    >
      <div className="relative aspect-[4/5] overflow-hidden bg-[#F3F1EC]">
        <button
          type="button"
          className="absolute inset-0 z-10 cursor-zoom-in"
          onClick={() => onDetails(product)}
          aria-label={`View ${product.title}`}
          data-testid={`product-details-trigger-${product.id}`}
        />
        <img
          src={product.image}
          alt={product.title}
          className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
          data-testid={`product-card-image-${product.id}`}
        />
        <div className="absolute left-3 top-3 flex items-center gap-2">
          <Badge data-testid={`product-edition-badge-${product.id}`} className="rounded-none border border-[#D8D3C7] bg-[#F9F8F5]/90 font-mono text-[10px] uppercase tracking-[0.14em] text-[#3D3934] shadow-none backdrop-blur-sm">
            {product.edition}
          </Badge>
        </div>
        <Button
          type="button"
          onClick={() => onAdd(product)}
          disabled={product.stock === 0}
          className="absolute bottom-3 left-3 right-3 z-20 translate-y-3 rounded-none bg-[#1A1917] text-xs uppercase tracking-[0.16em] text-white opacity-0 transition-[transform,opacity] duration-300 hover:bg-[#C85A32] group-hover:translate-y-0 group-hover:opacity-100 disabled:cursor-not-allowed"
          data-testid={`product-quick-add-${product.id}`}
        >
          {product.stock === 0 ? "Sold out" : "Quick add"}
        </Button>
      </div>
      <div className="flex flex-1 flex-col border-b border-[#E8E5DC] pb-5 pt-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#8C8479]" data-testid={`product-category-${product.id}`}>
              {product.category}
            </p>
            <button
              type="button"
              className="mt-1 text-left font-display text-xl leading-tight text-[#1A1917] underline-offset-4 transition-colors hover:text-[#C85A32] hover:underline"
              onClick={() => onDetails(product)}
              data-testid={`product-card-title-${product.id}`}
            >
              {product.title}
            </button>
            <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.1em] text-[#8C8479]" data-testid={`product-seller-${product.id}`}>{product.seller_name}</p>
          </div>
          <p className="shrink-0 pt-1 font-mono text-sm font-semibold text-[#1A1917]" data-testid={`product-card-price-${product.id}`}>
            {money(product.price)}
          </p>
        </div>
        <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-[#6B655B]" data-testid={`product-materials-${product.id}`}>
          {product.materials}
        </p>
        <div className="mt-auto flex items-center justify-between pt-4 text-[11px] text-[#8C8479]">
          <span className="flex items-center gap-1 font-mono" data-testid={`product-rating-${product.id}`}>
            <Star className="h-3 w-3 fill-[#D4A373] text-[#D4A373]" /> {product.rating} · {product.reviews_count} reviews
          </span>
          <span className={product.stock < 4 ? "text-[#C85A32]" : "text-[#4E6B56]"} data-testid={`product-stock-${product.id}`}>
            {product.stock < 4 ? `${product.stock} left` : "In studio"}
          </span>
        </div>
      </div>
    </article>
  );
}

function QuantityControl({ item, onDecrease, onIncrease }: {
  item: CartItem;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  return (
    <div className="flex h-9 items-center border border-[#D8D3C7] bg-[#F9F8F5]" data-testid={`cart-quantity-control-${item.id}`}>
      <button type="button" onClick={onDecrease} className="grid h-full w-8 place-items-center text-[#59534B] transition-colors hover:bg-[#EDE8DF]" aria-label={`Decrease ${item.title}`} data-testid={`cart-qty-decrease-${item.id}`}>
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="w-7 text-center font-mono text-xs text-[#1A1917]" data-testid={`cart-qty-value-${item.id}`}>{item.quantity}</span>
      <button type="button" onClick={onIncrease} className="grid h-full w-8 place-items-center text-[#59534B] transition-colors hover:bg-[#EDE8DF]" aria-label={`Increase ${item.title}`} data-testid={`cart-qty-increase-${item.id}`}>
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function ProductModal({ product, onClose, onAdd }: { product: Product | null; onClose: () => void; onAdd: (product: Product, quantity: number) => void }) {
  const [quantity, setQuantity] = useState(1);
  const detailQuery = useQuery({
    queryKey: ["product", product?.id],
    queryFn: () => apiGet<Product>(`/products/${product?.id}`),
    enabled: Boolean(product),
    retry: false,
  });
  const detail = detailQuery.data ?? product;

  useEffect(() => {
    setQuantity(1);
  }, [product?.id]);

  if (!product || !detail) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#1A1917]/45 p-0 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" data-testid="product-detail-dialog">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close product details" onClick={onClose} data-testid="product-detail-backdrop" />
      <div className="relative z-10 grid max-h-[92vh] w-full max-w-4xl overflow-y-auto bg-[#FBFBF9] shadow-2xl sm:grid-cols-2 sm:overflow-hidden" data-testid={`product-detail-panel-${detail.id}`}>
        <div className="relative min-h-[340px] bg-[#F3F1EC] sm:min-h-[620px]">
          <img src={detail.image} alt={detail.title} className="h-full w-full object-cover" data-testid={`product-detail-image-${detail.id}`} />
          <span className="absolute left-4 top-4 bg-[#F9F8F5]/90 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#3D3934]" data-testid={`product-detail-edition-${detail.id}`}>{detail.edition}</span>
        </div>
        <div className="relative flex flex-col p-6 sm:p-10">
          <button type="button" onClick={onClose} className="absolute right-4 top-4 grid h-9 w-9 place-items-center text-[#59534B] transition-colors hover:bg-[#F3F1EC] hover:text-[#1A1917]" aria-label="Close product details" data-testid="product-detail-close-button"><X className="h-5 w-5" /></button>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#8C8479]" data-testid="product-detail-category">{detail.category}</p>
          <h2 className="mt-3 pr-8 font-display text-4xl leading-[1.05] text-[#1A1917]" data-testid="product-detail-title">{detail.title}</h2>
          <p className="mt-2 font-mono text-[9px] uppercase tracking-[0.12em] text-[#8C8479]">Made by {detail.seller_name}</p>
          <p className="mt-4 font-mono text-lg text-[#1A1917]" data-testid="product-detail-price">{money(detail.price)}</p>
          <p className="mt-6 text-sm leading-relaxed text-[#59534B]" data-testid="product-detail-description">{detail.description}</p>
          <div className="mt-8 grid grid-cols-2 gap-4 border-y border-[#E8E5DC] py-5 text-xs" data-testid="product-detail-specifications">
            <div><p className="font-mono uppercase tracking-[0.14em] text-[#8C8479]">Materials</p><p className="mt-2 leading-relaxed text-[#3D3934]">{detail.materials}</p></div>
            <div><p className="font-mono uppercase tracking-[0.14em] text-[#8C8479]">Dimensions</p><p className="mt-2 leading-relaxed text-[#3D3934]">{detail.dimensions}</p></div>
          </div>
          <div className="mt-auto pt-8">
            <div className="flex items-center justify-between gap-4">
              <div className="flex h-12 items-center border border-[#D8D3C7]" data-testid="product-modal-quantity-control">
                <button type="button" className="grid h-full w-12 place-items-center transition-colors hover:bg-[#F3F1EC]" onClick={() => setQuantity(Math.max(1, quantity - 1))} data-testid="modal-qty-decrease"><Minus className="h-4 w-4" /></button>
                <span className="w-10 text-center font-mono" data-testid="modal-qty-value">{quantity}</span>
                <button type="button" className="grid h-full w-12 place-items-center transition-colors hover:bg-[#F3F1EC]" onClick={() => setQuantity(Math.min(detail.stock, quantity + 1))} data-testid="modal-qty-increase"><Plus className="h-4 w-4" /></button>
              </div>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8C8479]">{detail.stock} available</span>
            </div>
            <Button type="button" disabled={detail.stock === 0} onClick={() => { onAdd(detail, quantity); onClose(); }} className="mt-4 h-14 w-full rounded-none bg-[#C85A32] text-xs uppercase tracking-[0.18em] text-white shadow-none transition-colors hover:bg-[#B34C26]" data-testid="modal-add-to-cart-button">
              Add to collection bag <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CartDrawer({ cart, open, onClose, onChangeQuantity, onRemove, onCheckout }: {
  cart: CartItem[];
  open: boolean;
  onClose: () => void;
  onChangeQuantity: (id: string, delta: number) => void;
  onRemove: (id: string) => void;
  onCheckout: () => void;
}) {
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const goal = 300;
  const remaining = Math.max(0, goal - subtotal);
  const shipping = subtotal >= goal || cart.length === 0 ? 0 : 18;
  const tax = subtotal * 0.0825;
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] bg-[#1A1917]/40 backdrop-blur-sm" data-testid="cart-drawer-overlay">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close collection bag" onClick={onClose} data-testid="cart-drawer-backdrop" />
      <aside className="absolute bottom-0 right-0 top-0 flex w-full max-w-[480px] animate-drawer-in flex-col bg-[#FBFBF9] shadow-2xl" data-testid="cart-drawer">
        <div className="border-b border-[#E8E5DC] bg-[#F3F1EC] px-6 py-5">
          <div className="flex items-center justify-between">
            <div><p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#8C8479]">Your collection</p><h2 className="mt-1 font-display text-3xl text-[#1A1917]">The bag</h2></div>
            <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center text-[#59534B] transition-colors hover:bg-[#E8E5DC]" aria-label="Close bag" data-testid="cart-drawer-close-button"><X className="h-5 w-5" /></button>
          </div>
          <div className="mt-5" data-testid="shipping-progress">
            <div className="flex justify-between font-mono text-[10px] uppercase tracking-[0.12em] text-[#6B655B]"><span>{remaining > 0 ? `Add ${money(remaining)} for complimentary transit` : "Complimentary transit unlocked"}</span><span>{money(Math.min(subtotal, goal))} / {money(goal)}</span></div>
            <div className="mt-2 h-1 bg-[#D8D3C7]"><div className="h-full bg-[#4E6B56] transition-[width] duration-500" style={{ width: `${Math.min(100, (subtotal / goal) * 100)}%` }} /></div>
          </div>
        </div>
        {cart.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-8 text-center" data-testid="cart-empty-state">
            <div className="grid h-16 w-16 place-items-center rounded-full bg-[#EDE8DF] text-[#C85A32]"><ShoppingBag className="h-7 w-7" /></div>
            <h3 className="mt-5 font-display text-2xl text-[#1A1917]" data-testid="cart-empty-title">Your collection bag is empty</h3>
            <p className="mt-2 max-w-xs text-sm leading-relaxed text-[#6B655B]" data-testid="cart-empty-copy">Begin with one considered piece. We will wrap every object in studio paper.</p>
            <Button type="button" onClick={onClose} className="mt-7 rounded-none bg-[#1A1917] px-6 text-xs uppercase tracking-[0.16em] text-white hover:bg-[#C85A32]" data-testid="cart-empty-continue-button">Explore the collection</Button>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-6 py-4">
              {cart.map((item) => (
                <div key={item.id} className="flex gap-4 border-b border-[#E8E5DC] py-5" data-testid={`cart-item-row-${item.id}`}>
                  <img src={item.image} alt={item.title} className="h-20 w-16 object-cover" data-testid={`cart-item-image-${item.id}`} />
                  <div className="min-w-0 flex-1"><div className="flex justify-between gap-3"><p className="font-display text-lg leading-tight text-[#1A1917]" data-testid={`cart-item-title-${item.id}`}>{item.title}</p><p className="font-mono text-sm text-[#1A1917]" data-testid={`cart-item-price-${item.id}`}>{money(item.price * item.quantity)}</p></div><p className="mt-1 truncate text-xs text-[#8C8479]">{item.materials}</p><div className="mt-3 flex items-center justify-between"><QuantityControl item={item} onDecrease={() => onChangeQuantity(item.id, -1)} onIncrease={() => onChangeQuantity(item.id, 1)} /><button type="button" onClick={() => onRemove(item.id)} className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8C8479] underline-offset-4 hover:text-[#C85A32] hover:underline" data-testid={`cart-item-remove-${item.id}`}>Remove</button></div></div>
                </div>
              ))}
            </div>
            <div className="border-t border-[#D8D3C7] bg-[#F3F1EC] px-6 py-5" data-testid="cart-order-summary">
              <div className="space-y-2 text-sm text-[#6B655B]"><div className="flex justify-between"><span>Subtotal</span><span className="font-mono text-[#1A1917]" data-testid="cart-subtotal-display">{money(subtotal)}</span></div><div className="flex justify-between"><span>Studio transit</span><span className="font-mono text-[#1A1917]">{shipping === 0 ? "Complimentary" : money(shipping)}</span></div><div className="flex justify-between"><span>Estimated tax</span><span className="font-mono text-[#1A1917]">{money(tax)}</span></div><div className="flex justify-between border-t border-[#D8D3C7] pt-3 text-base text-[#1A1917]"><span>Total</span><span className="font-mono font-semibold">{money(subtotal + shipping + tax)}</span></div></div>
              <Button type="button" onClick={onCheckout} className="mt-5 h-13 w-full rounded-none bg-[#C85A32] text-xs uppercase tracking-[0.16em] text-white hover:bg-[#B34C26]" data-testid="cart-checkout-button">Proceed to studio checkout <ArrowRight className="ml-2 h-4 w-4" /></Button>
              <p className="mt-3 flex items-center justify-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#8C8479]"><Leaf className="h-3 w-3 text-[#4E6B56]" /> Wrapped with low-impact materials</p>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

export default function Home() {
  const queryClient = useQueryClient();
  const { user, loading: authLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const returnParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const checkoutSessionId = returnParams.get("session_id");
  const cancelledOrderId = returnParams.get("payment") === "cancel" ? returnParams.get("order_id") : null;
  const handledCancelOrderId = useRef<string | null>(null);
  const [category, setCategory] = useState("All Works");
  const [search, setSearch] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sort, setSort] = useState("curated");
  const [cart, setCart] = useState<CartItem[]>(readCart);
  const [cartOpen, setCartOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<OrderResponse | null>(null);
  const [checkoutError, setCheckoutError] = useState("");
  const [shippingMethod, setShippingMethod] = useState<"standard" | "express">("standard");
  const [promoCode, setPromoCode] = useState("");
  const [form, setForm] = useState({ name: "", email: "", address: "", city: "" });

  useEffect(() => {
    if (user?.email) setForm((current) => ({ ...current, email: user.email }));
  }, [user?.email]);

  useEffect(() => {
    if (location.pathname !== "/checkout" || authLoading) return;
    if (user?.role === "buyer") {
      setCheckoutOpen(true);
    } else if (user?.role === "seller") {
      navigate("/seller", { replace: true });
    } else {
      navigate("/login?role=buyer&next=%2Fcheckout", { replace: true });
    }
  }, [authLoading, location.pathname, navigate, user?.role]);

  const productsQuery = useQuery({
    queryKey: ["products", category, search, inStockOnly, sort],
    queryFn: () => fetchProducts(category, search, inStockOnly, sort),
    retry: false,
  });
  const products = productsQuery.data ?? [];
  const categoryOptions = [...new Set([...CATEGORIES, ...products.map((product) => product.category)])];
  const paymentQuery = useQuery({
    queryKey: ["checkout-payment", checkoutSessionId],
    queryFn: () => apiGet<OrderResponse>(`/orders/checkout/${encodeURIComponent(checkoutSessionId ?? "")}`),
    enabled: Boolean(checkoutSessionId),
    retry: false,
  });
  const cancelMutation = useMutation({
    mutationFn: (orderId: string) => apiPost<OrderResponse>(`/orders/${encodeURIComponent(orderId)}/cancel`),
    onSuccess: (order) => {
      if (order.status === "paid") {
        setConfirmation(order);
        setCart([]);
        void queryClient.invalidateQueries({ queryKey: ["products"] });
      } else {
        toast.info("Payment cancelled. No charge was made.");
      }
      window.history.replaceState({}, "", window.location.pathname);
    },
    onError: () => {
      toast.error("We could not confirm checkout cancellation. Please contact the studio.");
      window.history.replaceState({}, "", window.location.pathname);
    },
  });
  const cancelOrder = cancelMutation.mutate;
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = useMemo(() => cart.reduce((sum, item) => sum + item.price * item.quantity, 0), [cart]);
  const discount = promoCode.trim().toUpperCase() === "ATELIER10" ? roundMoney(subtotal * 0.1) : 0;
  const shipping = subtotal - discount >= 300 || cart.length === 0 ? 0 : 18;
  const total = roundMoney(subtotal - discount + shipping + roundMoney((subtotal - discount) * 0.0825));

  useEffect(() => {
    localStorage.setItem("atelier-kin-cart", JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    if (paymentQuery.data?.status === "paid") {
      setConfirmation(paymentQuery.data);
      setCart([]);
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      window.history.replaceState({}, "", window.location.pathname);
    } else if (paymentQuery.isError) {
      toast.error("We could not verify your payment. Please contact the studio.");
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [paymentQuery.data, paymentQuery.isError, queryClient]);

  useEffect(() => {
    if (cancelledOrderId && handledCancelOrderId.current !== cancelledOrderId) {
      handledCancelOrderId.current = cancelledOrderId;
      cancelOrder(cancelledOrderId);
    }
  }, [cancelledOrderId, cancelOrder]);

  const addToCart = (product: Product, quantity = 1) => {
    setCart((current) => {
      const existing = current.find((item) => item.id === product.id);
      if (existing) return current.map((item) => item.id === product.id ? { ...item, quantity: Math.min(product.stock, item.quantity + quantity) } : item);
      return [...current, { ...product, quantity: Math.min(product.stock, quantity) }];
    });
    toast.success(`${product.title} added to your bag`, { id: "cart-toast", duration: 2200 });
  };

  const changeQuantity = (id: string, delta: number) => {
    setCart((current) => current.map((item) => item.id === id ? { ...item, quantity: Math.max(0, Math.min(item.stock, item.quantity + delta)) } : item).filter((item) => item.quantity > 0));
  };

  const orderMutation = useMutation({
    mutationFn: (payload: OrderCreate) => apiPost<CheckoutSessionResponse>("/orders", payload),
    onSuccess: (checkout) => {
      window.location.assign(checkout.checkout_url);
    },
    onError: (error) => {
      if (error instanceof ApiError && [409, 422, 502, 503].includes(error.status)) {
        const body = error.body;
        if (body && typeof body === "object" && "detail" in body && typeof body.detail === "string") {
          setCheckoutError(body.detail);
          return;
        }
      }
      setCheckoutError("We could not complete the studio order. Please try again.");
    },
  });

  const submitOrder = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCheckoutError("");
    orderMutation.mutate({
      items: cart.map(({ id, quantity }) => ({ product_id: id, quantity })),
      shipping_details: { ...form, shipping_method: shippingMethod },
      promo_code: promoCode.trim().toUpperCase() || undefined,
    });
  };

  const closeCheckout = () => {
    setCheckoutOpen(false);
    if (location.pathname === "/checkout") navigate("/", { replace: true });
  };

  const requestCheckout = () => {
    setCartOpen(false);
    if (user?.role === "buyer") {
      setCheckoutOpen(true);
    } else if (user?.role === "seller") {
      toast.info("Sign in with a buyer account to place an order.");
      navigate("/seller");
    } else {
      navigate("/login?role=buyer&next=%2Fcheckout");
    }
  };

  return (
    <div className="paper-grain min-h-svh bg-[#F9F8F5] text-[#1A1917]" data-testid="storefront-page">
      <div className="flex h-8 items-center justify-center bg-[#1A1917] px-4 text-center font-mono text-[10px] uppercase tracking-[0.16em] text-[#EDE8DF]" data-testid="announcement-bar">Series 04 is now in studio · Complimentary insured transit over $300</div>
      <header className="sticky top-0 z-50 border-b border-[#E6E3DB]/80 bg-[#F9F8F5]/90 backdrop-blur-xl" data-testid="storefront-header">
        <div className="mx-auto flex h-[76px] max-w-[1440px] items-center justify-between gap-4 px-5 sm:px-8 lg:grid lg:grid-cols-[1fr_auto_1fr]">
          <nav className="hidden items-center gap-5 lg:flex" aria-label="Main navigation" data-testid="main-navigation"><a href="#collection" className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#59534B] transition-colors hover:text-[#C85A32]" data-testid="nav-collection-link">Collection</a><a href="#story" className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#59534B] transition-colors hover:text-[#C85A32]" data-testid="nav-story-link">Our process</a><span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8C8479]" data-testid="nav-edition-label">Edition 04</span></nav>
          <a href="#top" className="font-display text-2xl tracking-[0.08em] text-[#1A1917]" data-testid="brand-logo-link">ATELIER KIN</a>
          <div className="flex items-center justify-end gap-2 sm:gap-4">{user ? <Link to={user.role === "seller" ? "/seller" : "/account"} className="font-mono text-[9px] uppercase tracking-[0.1em] text-[#59534B] hover:text-[#C85A32]" data-testid="account-navigation-link">{user.role === "seller" ? "Studio" : "Account"}</Link> : <Link to="/login" className="font-mono text-[9px] uppercase tracking-[0.1em] text-[#59534B] hover:text-[#C85A32]" data-testid="sign-in-navigation-link">Sign in</Link>}<label className="hidden items-center gap-2 border-b border-[#D8D3C7] pb-1 sm:flex" data-testid="header-search-control"><Search className="h-4 w-4 text-[#8C8479]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search objects" className="w-28 bg-transparent text-xs outline-none placeholder:text-[#8C8479]" aria-label="Search objects" data-testid="product-search-input" />{search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search" data-testid="product-search-clear-button"><X className="h-3.5 w-3.5 text-[#8C8479]" /></button>}</label><button type="button" onClick={() => setCartOpen(true)} className="relative flex items-center gap-2 px-1 py-2 text-[#59534B] transition-colors hover:text-[#C85A32]" aria-label="Open collection bag" data-testid="cart-drawer-trigger-button"><ShoppingBag className="h-5 w-5" /><span className="hidden font-mono text-[10px] uppercase tracking-[0.13em] sm:inline">Bag</span>{itemCount > 0 && <span className="absolute -right-2 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#C85A32] px-1 font-mono text-[9px] text-white" data-testid="cart-item-count-badge">{itemCount}</span>}</button></div>
        </div>
      </header>

      <main id="top">
        <section className="mx-auto grid max-w-[1440px] grid-cols-12 gap-6 px-5 pb-20 pt-10 sm:px-8 sm:pt-14 lg:pb-28 lg:pt-20" data-testid="hero-section">
          <div className="col-span-12 flex flex-col justify-center lg:col-span-7 lg:pr-16"><p className="animate-fade-up font-mono text-[11px] uppercase tracking-[0.24em] text-[#C85A32]" data-testid="hero-overline">Series 04 · Clay & shadow</p><h1 className="mt-6 max-w-3xl animate-fade-up font-display text-5xl leading-[1.02] tracking-tight text-[#1A1917] sm:text-6xl lg:text-[76px]" data-testid="hero-title">Objects with a<br /><em className="text-[#C85A32]">quiet gravity.</em></h1><p className="mt-7 max-w-md animate-fade-up text-base leading-relaxed text-[#59534B]" style={{ animationDelay: "120ms" }} data-testid="hero-description">Small-batch vessels, tableware, and light shaped by hand, fire, and the patience of good materials.</p><div className="mt-9 flex flex-wrap items-center gap-5 animate-fade-up" style={{ animationDelay: "180ms" }}><a href="#collection" className="inline-flex h-12 items-center bg-[#C85A32] px-6 text-xs uppercase tracking-[0.16em] text-white transition-colors hover:bg-[#B34C26]" data-testid="hero-explore-button">Explore Series 04 <ArrowRight className="ml-3 h-4 w-4" /></a><a href="#story" className="inline-flex items-center text-xs uppercase tracking-[0.16em] text-[#59534B] underline decoration-[#D8D3C7] underline-offset-8 transition-colors hover:text-[#C85A32]" data-testid="hero-process-link">The studio process <ArrowUpRight className="ml-2 h-4 w-4" /></a></div><div className="mt-14 flex gap-8 border-t border-[#E8E5DC] pt-5 font-mono text-[10px] uppercase tracking-[0.13em] text-[#8C8479]" data-testid="hero-trust-notes"><span>01 / Hand formed</span><span>02 / Traceable clay</span><span>03 / Made to last</span></div></div>
          <div className="relative col-span-12 min-h-[430px] overflow-hidden border border-[#E8E5DC] bg-[#F3F1EC] lg:col-span-5 lg:min-h-[620px]" data-testid="hero-image-panel"><img src={HERO_IMAGE} alt="Handmade architectural ceramic vessel" className="h-full w-full object-cover transition-transform duration-1000 hover:scale-[1.03]" data-testid="hero-image" /><div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#1A1917]/55 to-transparent p-5 pt-24 text-white"><p className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/75">Form No. 09</p><p className="mt-2 font-display text-2xl">The Torus Vessel</p></div><div className="absolute right-4 top-4 flex items-center gap-2 bg-[#F9F8F5]/90 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.13em] text-[#3D3934]"><span className="h-2 w-2 rounded-full bg-[#4E6B56]" /> 6 in this batch</div></div>
        </section>

        <section id="collection" className="mx-auto max-w-[1440px] scroll-mt-24 px-5 pb-24 sm:px-8 lg:pb-32" data-testid="collection-section">
          <div className="flex flex-col justify-between gap-6 border-y border-[#E8E5DC] py-6 lg:flex-row lg:items-center" data-testid="collection-filter-bar"><div className="flex flex-wrap items-center gap-2"><SlidersHorizontal className="mr-2 h-4 w-4 text-[#8C8479]" />{categoryOptions.map((item) => <button type="button" key={item} onClick={() => setCategory(item)} className={`border px-3 py-2 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors ${category === item ? "border-[#1A1917] bg-[#1A1917] text-white" : "border-transparent text-[#6B655B] hover:border-[#D8D3C7] hover:text-[#1A1917]"}`} data-testid={`category-filter-${item.toLowerCase().replaceAll(" ", "-").replaceAll("&", "and")}`}>{item}</button>)}</div><div className="flex items-center gap-4"><label className="flex cursor-pointer items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#6B655B]" data-testid="filter-instock-control"><input type="checkbox" checked={inStockOnly} onChange={(event) => setInStockOnly(event.target.checked)} className="h-4 w-4 accent-[#C85A32]" data-testid="filter-instock-toggle" /> In studio</label><label className="relative flex items-center gap-2 border-b border-[#D8D3C7] pb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#6B655B]" data-testid="product-sort-control"><select value={sort} onChange={(event) => setSort(event.target.value)} className="appearance-none bg-transparent pr-6 outline-none" aria-label="Sort products" data-testid="product-sort-select"><option value="curated">Curated</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="rating">Highest rated</option></select><ChevronDown className="pointer-events-none absolute right-0 h-3.5 w-3.5" /></label></div></div>
          <div className="mt-12 flex items-end justify-between gap-4"><div><p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#C85A32]">The collection</p><h2 className="mt-3 font-display text-4xl text-[#1A1917] sm:text-5xl" data-testid="collection-title">Considered forms</h2></div><p className="hidden max-w-xs text-right text-sm leading-relaxed text-[#6B655B] md:block" data-testid="collection-description">Limited objects for daily rituals, gathered from our Kyoto and Copenhagen studios.</p></div>
          {productsQuery.isLoading ? <div className="mt-12 grid grid-cols-1 gap-x-5 gap-y-12 sm:grid-cols-2 lg:grid-cols-4" data-testid="product-loading-grid">{[1, 2, 3, 4].map((item) => <div key={item} className="animate-pulse"><div className="aspect-[4/5] bg-[#EDE8DF]" /><div className="mt-4 h-3 w-24 bg-[#EDE8DF]" /><div className="mt-3 h-6 w-40 bg-[#EDE8DF]" /></div>)}</div> : productsQuery.isError ? <div className="mt-12 border border-dashed border-[#D8D3C7] px-8 py-16 text-center" role="alert" data-testid="product-load-error"><h3 className="font-display text-2xl">The collection is unavailable</h3><p className="mt-2 text-sm text-[#6B655B]">Please check your connection and try again.</p><Button type="button" onClick={() => void productsQuery.refetch()} className="mt-5 rounded-none bg-[#1A1917] text-xs uppercase tracking-[0.16em] text-white hover:bg-[#C85A32]">Retry</Button></div> : products.length === 0 ? <div className="mt-12 border border-dashed border-[#D8D3C7] px-8 py-20 text-center" data-testid="empty-search-state"><Search className="mx-auto h-7 w-7 text-[#C85A32]" /><h3 className="mt-4 font-display text-2xl" data-testid="empty-search-title">No objects found</h3><p className="mt-2 text-sm text-[#6B655B]" data-testid="empty-search-copy">Try a different material, category, or return to the full collection.</p><button type="button" className="mt-5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#C85A32] underline underline-offset-4" onClick={() => { setSearch(""); setCategory("All Works"); setInStockOnly(false); }} data-testid="empty-search-reset-button">Reset the filters</button></div> : <div className="mt-12 grid grid-cols-1 gap-x-5 gap-y-12 sm:grid-cols-2 lg:grid-cols-4" data-testid="product-grid">{products.map((product, index) => <ProductCard key={product.id} product={product} index={index} onDetails={setSelectedProduct} onAdd={addToCart} />)}</div>}
        </section>

        <section id="story" className="scroll-mt-24 border-y border-[#E8E5DC] bg-[#F3F1EC]" data-testid="story-section"><div className="mx-auto grid max-w-[1440px] grid-cols-12 gap-8 px-5 py-20 sm:px-8 lg:py-28"><div className="col-span-12 overflow-hidden lg:col-span-5"><img src="https://images.unsplash.com/photo-1595351298020-038700609878?auto=format&fit=crop&w=1100&q=85" alt="Ceramicist shaping clay on a studio wheel" className="aspect-[4/5] h-full w-full object-cover" data-testid="story-image" /></div><div className="col-span-12 flex flex-col justify-center lg:col-span-6 lg:col-start-7"><p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#C85A32]">The studio dispatch</p><h2 className="mt-5 max-w-xl font-display text-4xl leading-tight sm:text-5xl" data-testid="story-title">Made slowly.<br /><em>Used daily.</em></h2><p className="mt-7 max-w-lg text-base leading-relaxed text-[#59534B]" data-testid="story-description">We work in small runs because the hand should remain visible. Each object moves through the studio at the pace of its material: clay is centered, glaze is layered, and every final piece is held to the light before it travels to you.</p><div className="mt-9 grid max-w-lg grid-cols-2 gap-x-8 gap-y-6 border-t border-[#D8D3C7] pt-6 text-xs"><div data-testid="story-detail-materials"><p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8C8479]">Materials</p><p className="mt-2 text-[#3D3934]">Local clays · low-impact glazes</p></div><div data-testid="story-detail-shipping"><p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8C8479]">Transit</p><p className="mt-2 text-[#3D3934]">Insured, plastic-free wrapping</p></div></div><a href="#collection" className="mt-10 inline-flex items-center self-start font-mono text-[10px] uppercase tracking-[0.16em] text-[#1A1917] underline decoration-[#C85A32] underline-offset-8 transition-colors hover:text-[#C85A32]" data-testid="story-collection-link">Meet the objects <ArrowRight className="ml-2 h-4 w-4" /></a></div></div></section>
      </main>

      <footer className="mx-auto flex max-w-[1440px] flex-col gap-4 px-5 py-8 text-[10px] uppercase tracking-[0.14em] text-[#8C8479] sm:flex-row sm:items-center sm:justify-between sm:px-8" data-testid="storefront-footer"><span data-testid="footer-brand">ATELIER KIN / Object studio</span><span data-testid="footer-note">Designed for quiet rituals · © 2025</span><span data-testid="footer-currency">USD / Global shipping</span></footer>

      <CartDrawer cart={cart} open={cartOpen} onClose={() => setCartOpen(false)} onChangeQuantity={changeQuantity} onRemove={(id) => setCart((current) => current.filter((item) => item.id !== id))} onCheckout={requestCheckout} />
      <ProductModal product={selectedProduct} onClose={() => setSelectedProduct(null)} onAdd={addToCart} />

      {checkoutOpen && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-[#1A1917]/45 p-0 backdrop-blur-sm sm:items-center sm:p-6" data-testid="checkout-dialog">
          <button type="button" className="absolute inset-0 cursor-default" aria-label="Close checkout" onClick={closeCheckout} data-testid="checkout-backdrop" />
          <div className="relative z-10 max-h-[94vh] w-full max-w-2xl overflow-y-auto bg-[#FBFBF9] p-6 sm:p-10">
            <button type="button" onClick={closeCheckout} className="absolute right-4 top-4 grid h-9 w-9 place-items-center text-[#59534B] hover:bg-[#F3F1EC]" aria-label="Close checkout" data-testid="checkout-close-button"><X className="h-5 w-5" /></button>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#C85A32]">Studio checkout</p>
            <h2 className="mt-3 font-display text-4xl" data-testid="checkout-title">Where should we send it?</h2>
            <p className="mt-3 text-sm leading-relaxed text-[#6B655B]" data-testid="checkout-intro">A considered delivery for {itemCount} {itemCount === 1 ? "object" : "objects"}. Payment is securely processed by Stripe.</p>
            <form onSubmit={submitOrder} className="mt-8 space-y-5" data-testid="checkout-form">
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="space-y-2 text-xs text-[#59534B]">Full name<Input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Mina Ito" data-testid="checkout-input-name" /></label>
                <label className="space-y-2 text-xs text-[#59534B]">Order updates to<Input required type="email" readOnly value={form.email} placeholder="Your account email" className="read-only:bg-[#F3F1EC]" data-testid="checkout-input-email" /></label>
              </div>
              <label className="block space-y-2 text-xs text-[#59534B]">Street address<Input required value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} placeholder="14 Cedar Lane" data-testid="checkout-input-address" /></label>
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="space-y-2 text-xs text-[#59534B]">City / region<Input required value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} placeholder="Brooklyn, NY" data-testid="checkout-input-city" /></label>
                <label className="space-y-2 text-xs text-[#59534B]">Courier<select value={shippingMethod} onChange={(event) => setShippingMethod(event.target.value as "standard" | "express")} className="mt-2 h-10 w-full border border-[#D8D3C7] bg-[#F9F8F5] px-3 text-sm outline-none focus:border-[#C85A32]" data-testid="checkout-shipping-select"><option value="standard">Standard · 5–7 days</option><option value="express">Studio express · 2–3 days</option></select></label>
              </div>
              <div className="flex gap-2 border-y border-[#E8E5DC] py-5">
                <Input value={promoCode} onChange={(event) => setPromoCode(event.target.value)} placeholder="Promo code" className="h-11" data-testid="checkout-promo-input" />
                <button type="button" onClick={() => setPromoCode(promoCode.trim().toUpperCase())} className="h-11 border border-[#D8D3C7] px-4 font-mono text-[10px] uppercase tracking-[0.12em] text-[#59534B] transition-colors hover:bg-[#EDE8DF]" data-testid="checkout-promo-apply-button">Apply</button>
              </div>
              {promoCode.toUpperCase() === "ATELIER10" && <p className="-mt-3 flex items-center gap-2 text-xs text-[#4E6B56]" data-testid="checkout-promo-success"><Check className="h-4 w-4" /> Atelier 10% studio credit applied</p>}
              <div className="space-y-2 bg-[#F3F1EC] p-5 text-sm" data-testid="checkout-total-summary">
                <div className="flex justify-between text-[#6B655B]"><span>Collection subtotal</span><span className="font-mono">{money(subtotal)}</span></div>
                {discount > 0 && <div className="flex justify-between text-[#4E6B56]"><span>Studio credit</span><span className="font-mono">−{money(discount)}</span></div>}
                <div className="flex justify-between text-[#6B655B]"><span>Transit</span><span className="font-mono">{shipping === 0 ? "Complimentary" : money(shipping)}</span></div>
                <div className="flex justify-between border-t border-[#D8D3C7] pt-3 text-base"><span>Total today</span><span className="font-mono font-semibold" data-testid="checkout-total-display">{money(total)}</span></div>
              </div>
              {checkoutError && <p className="text-sm text-[#C85A32]" data-testid="checkout-error">{checkoutError}</p>}
              <Button type="submit" disabled={orderMutation.isPending || cart.length === 0} className="h-14 w-full rounded-none bg-[#C85A32] text-xs uppercase tracking-[0.16em] text-white hover:bg-[#B34C26]" data-testid="checkout-submit-order-button">{orderMutation.isPending ? "Preparing secure checkout…" : `Continue to payment · ${money(total)}`} <ArrowRight className="ml-2 h-4 w-4" /></Button>
              <p className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#8C8479]"><Truck className="h-3.5 w-3.5" /> Secure card payment by Stripe</p>
            </form>
          </div>
        </div>
      )}

      {confirmation && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#1A1917]/60 p-5 backdrop-blur-sm" data-testid="order-confirmation-container">
          <div className="w-full max-w-lg bg-[#FBFBF9] p-8 text-center sm:p-12">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#E6EFE7] text-[#4E6B56]"><CircleCheck className="h-7 w-7" /></div>
            <p className="mt-7 font-mono text-[10px] uppercase tracking-[0.2em] text-[#4E6B56]">Payment confirmed</p>
            <h2 className="mt-3 font-display text-4xl leading-tight" data-testid="order-confirmation-title">A beautiful object<br /><em>is on its way.</em></h2>
            <p className="mt-5 text-sm leading-relaxed text-[#6B655B]" data-testid="order-confirmation-copy">Your payment is confirmed. Your studio collection is being prepared for dispatch.</p>
            <div className="mt-7 border-y border-[#E8E5DC] py-5">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8C8479]">Confirmation</p>
              <p className="mt-2 font-mono text-lg text-[#1A1917]" data-testid="order-confirmation-id">{confirmation.order_id}</p>
              <p className="mt-2 text-xs text-[#6B655B]" data-testid="order-confirmation-delivery">Estimated delivery · {confirmation.estimated_delivery}</p>
            </div>
            <Button type="button" onClick={() => setConfirmation(null)} className="mt-8 h-12 w-full rounded-none bg-[#1A1917] text-xs uppercase tracking-[0.16em] text-white hover:bg-[#C85A32]" data-testid="order-confirmation-continue-button">Continue exploring <ArrowRight className="ml-2 h-4 w-4" /></Button>
          </div>
        </div>
      )}
    </div>
  );
}