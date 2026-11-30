import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  ClipboardList,
  ImagePlus,
  PackageCheck,
  Plus,
  Store,
  Truck,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { endSession } from "@/lib/session";
import { useAuth } from "@/lib/authContext";
import type { Product, SellerOrder } from "@/lib/types";

interface ProductFields {
  title: string;
  category: string;
  price: string;
  stock: string;
  image: string;
  materials: string;
  dimensions: string;
  description: string;
  edition: string;
}

interface ProductPayload {
  title: string;
  category: string;
  price: number;
  stock: number;
  image: string;
  materials: string;
  dimensions: string;
  description: string;
  edition: string;
}

const EMPTY_PRODUCT: ProductFields = {
  title: "",
  category: "Ceramics & Vessels",
  price: "",
  stock: "0",
  image: "",
  materials: "",
  dimensions: "",
  description: "",
  edition: "Studio original",
};

const money = (amount: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);

function payloadFrom(fields: ProductFields): ProductPayload {
  return {
    title: fields.title.trim(),
    category: fields.category.trim(),
    price: Number(fields.price),
    stock: Number(fields.stock),
    image: fields.image.trim(),
    materials: fields.materials.trim(),
    dimensions: fields.dimensions.trim(),
    description: fields.description.trim(),
    edition: fields.edition.trim(),
  };
}

function fieldsFrom(product: Product): ProductFields {
  return {
    title: product.title,
    category: product.category,
    price: String(product.price),
    stock: String(product.stock),
    image: product.image,
    materials: product.materials,
    dimensions: product.dimensions,
    description: product.description,
    edition: product.edition,
  };
}

function ProductForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  pending,
}: {
  initial: ProductFields;
  submitLabel: string;
  onSubmit: (payload: ProductPayload) => void;
  onCancel?: () => void;
  pending: boolean;
}) {
  const [fields, setFields] = useState(initial);
  const update = (key: keyof ProductFields, value: string) =>
    setFields((current) => ({ ...current, [key]: value }));

  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        onSubmit(payloadFrom(fields));
      }}
    >
      <label className="space-y-2 text-xs text-[#59534B]">Object name
        <Input required minLength={3} maxLength={120} value={fields.title} onChange={(event) => update("title", event.target.value)} />
      </label>
      <label className="space-y-2 text-xs text-[#59534B]">Category
        <Input required minLength={2} maxLength={80} value={fields.category} onChange={(event) => update("category", event.target.value)} placeholder="Ceramics & Vessels" />
      </label>
      <label className="space-y-2 text-xs text-[#59534B]">Price (USD)
        <Input required type="number" min="0.01" max="100000" step="0.01" value={fields.price} onChange={(event) => update("price", event.target.value)} />
      </label>
      <label className="space-y-2 text-xs text-[#59534B]">Available stock
        <Input required type="number" min="0" max="100000" step="1" value={fields.stock} onChange={(event) => update("stock", event.target.value)} />
      </label>
      <label className="space-y-2 text-xs text-[#59534B] sm:col-span-2">Image URL
        <Input required type="url" maxLength={2048} value={fields.image} onChange={(event) => update("image", event.target.value)} placeholder="https://…" />
      </label>
      <label className="space-y-2 text-xs text-[#59534B]">Materials
        <Input required minLength={2} maxLength={500} value={fields.materials} onChange={(event) => update("materials", event.target.value)} />
      </label>
      <label className="space-y-2 text-xs text-[#59534B]">Dimensions
        <Input required minLength={2} maxLength={200} value={fields.dimensions} onChange={(event) => update("dimensions", event.target.value)} />
      </label>
      <label className="space-y-2 text-xs text-[#59534B] sm:col-span-2">Edition
        <Input required minLength={2} maxLength={100} value={fields.edition} onChange={(event) => update("edition", event.target.value)} />
      </label>
      <label className="space-y-2 text-xs text-[#59534B] sm:col-span-2">Description
        <Textarea required minLength={10} maxLength={5000} rows={4} value={fields.description} onChange={(event) => update("description", event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending} className="h-11 rounded-none bg-[#1A1917] px-5 font-mono text-[10px] uppercase tracking-[0.14em] text-white hover:bg-[#C85A32]">{pending ? "Saving…" : submitLabel}<Check className="ml-2 h-4 w-4" /></Button>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel} className="h-11 rounded-none px-5 font-mono text-[10px] uppercase tracking-[0.14em]">Cancel</Button>}
      </div>
    </form>
  );
}

function nextFulfillment(status: SellerOrder["fulfillment_status"]) {
  if (status === "paid") return "processing";
  if (status === "processing") return "shipped";
  if (status === "shipped") return "delivered";
  return null;
}

export default function SellerDashboard() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [showNewProduct, setShowNewProduct] = useState(false);
  const [editingProduct, setEditingProduct] = useState<string | null>(null);
  const [trackingNumbers, setTrackingNumbers] = useState<Record<string, string>>({});
  const productsQuery = useQuery({
    queryKey: ["seller", "products", user?.id],
    queryFn: () => apiGet<Product[]>("/products/mine"),
    enabled: Boolean(user),
  });
  const ordersQuery = useQuery({
    queryKey: ["seller", "orders", user?.id],
    queryFn: () => apiGet<SellerOrder[]>("/seller/orders"),
    enabled: Boolean(user),
  });
  const refreshSellerData = () => {
    void queryClient.invalidateQueries({ queryKey: ["seller"] });
    void queryClient.invalidateQueries({ queryKey: ["products"] });
  };
  const createProduct = useMutation({
    mutationFn: (payload: ProductPayload) => apiPost<Product>("/products", payload),
    onSuccess: () => {
      refreshSellerData();
      setShowNewProduct(false);
      toast.success("Your listing is now live.");
    },
    onError: () => toast.error("We could not publish this listing. Check the details and try again."),
  });
  const updateProduct = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: ProductPayload | { active: boolean } }) =>
      apiPatch<Product>(`/products/${encodeURIComponent(id)}`, payload),
    onSuccess: () => {
      refreshSellerData();
      setEditingProduct(null);
      toast.success("Listing updated.");
    },
    onError: () => toast.error("We could not update this listing. Please try again."),
  });
  const updateFulfillment = useMutation({
    mutationFn: ({ id, status, tracking_number }: { id: string; status: string; tracking_number: string }) =>
      apiPatch<SellerOrder>(`/seller/orders/${encodeURIComponent(id)}`, {
        status,
        ...(tracking_number ? { tracking_number } : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["seller", "orders", user?.id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer", "orders"] });
      toast.success("Order fulfillment updated.");
    },
    onError: () => toast.error("We could not update fulfillment. Refresh and try again."),
  });

  const products = productsQuery.data ?? [];
  const orders = ordersQuery.data ?? [];
  const liveListings = products.filter((product) => product.active);
  const lowStock = liveListings.filter((product) => product.stock <= 3).length;
  const openOrders = orders.filter((order) => order.fulfillment_status !== "delivered").length;

  return (
    <main className="paper-grain min-h-svh bg-[#F9F8F5] text-[#1A1917]" data-testid="seller-dashboard">
      <header className="border-b border-[#E8E5DC] bg-[#FBFBF9]">
        <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link to="/" className="font-display text-xl tracking-[0.08em]">ATELIER KIN</Link>
          <div className="flex items-center gap-4">
            <Link to="/" className="hidden font-mono text-[10px] uppercase tracking-[0.12em] text-[#6B655B] hover:text-[#C85A32] sm:block">View marketplace</Link>
            <button type="button" onClick={() => void endSession("/")} className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6B655B] hover:text-[#C85A32]" data-testid="seller-signout-button">Sign out</button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-9 sm:px-8 sm:py-12">
        <Link to="/" className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#8C8479] hover:text-[#C85A32]"><ArrowLeft className="h-4 w-4" /> Marketplace</Link>
        <section className="mt-7 flex flex-col justify-between gap-5 border-b border-[#E8E5DC] pb-8 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#C85A32]">Seller studio</p>
            <h1 className="mt-3 font-display text-4xl sm:text-5xl">{user?.store_name || user?.display_name}</h1>
            <p className="mt-3 text-sm text-[#6B655B]">A clear view of your work, your inventory, and each order on its way.</p>
          </div>
          <div className="flex items-center gap-3 self-start border border-[#E8E5DC] bg-[#FBFBF9] px-4 py-3 sm:self-auto">
            <Store className="h-5 w-5 text-[#C85A32]" /><div><p className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#8C8479]">Studio account</p><p className="mt-1 text-xs">{user?.email}</p></div>
          </div>
        </section>

        <section className="mt-7 grid gap-3 sm:grid-cols-3" aria-label="Studio overview">
          {[
            { label: "Live listings", value: liveListings.length, icon: Box },
            { label: "Restock soon", value: lowStock, icon: PackageCheck },
            { label: "Open orders", value: openOrders, icon: ClipboardList },
          ].map(({ label, value, icon: Icon }) => (
            <article key={label} className="flex items-center gap-4 border border-[#E8E5DC] bg-[#FBFBF9] p-5">
              <span className="grid h-11 w-11 place-items-center bg-[#F3F1EC] text-[#C85A32]"><Icon className="h-5 w-5" /></span>
              <div><p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#8C8479]">{label}</p><p className="mt-1 font-display text-2xl">{value}</p></div>
            </article>
          ))}
        </section>

        <section className="mt-12" aria-labelledby="seller-products-heading">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div><p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8C8479]">Your work</p><h2 id="seller-products-heading" className="mt-2 font-display text-3xl">Listings & inventory</h2></div>
            <Button type="button" onClick={() => setShowNewProduct((value) => !value)} className="h-11 rounded-none bg-[#C85A32] px-5 font-mono text-[10px] uppercase tracking-[0.14em] text-white hover:bg-[#B34C26]" data-testid="seller-add-listing-button"><Plus className="mr-2 h-4 w-4" /> Add a listing</Button>
          </div>
          {showNewProduct && (
            <div className="mt-5 border border-[#D8D3C7] bg-[#FBFBF9] p-5 sm:p-7" data-testid="seller-new-product-form">
              <div className="mb-5 flex items-center gap-3"><ImagePlus className="h-5 w-5 text-[#C85A32]" /><div><h3 className="font-display text-xl">Introduce a new object</h3><p className="mt-1 text-xs text-[#6B655B]">Set the details buyers will see. Product photos are added by URL.</p></div></div>
              <ProductForm initial={EMPTY_PRODUCT} submitLabel="Publish listing" pending={createProduct.isPending} onCancel={() => setShowNewProduct(false)} onSubmit={(payload) => createProduct.mutate(payload)} />
            </div>
          )}
          {productsQuery.isLoading ? (
            <div className="mt-5 border border-[#E8E5DC] bg-[#FBFBF9] p-8 text-sm text-[#6B655B]">Loading your studio listings…</div>
          ) : productsQuery.isError ? (
            <div className="mt-5 border border-[#E8E5DC] bg-[#FBFBF9] p-8" role="alert">Your listings could not be loaded. <Button variant="outline" className="ml-3 rounded-none" onClick={() => void productsQuery.refetch()}>Retry</Button></div>
          ) : products.length === 0 ? (
            <div className="mt-5 border border-dashed border-[#D8D3C7] bg-[#FBFBF9] px-6 py-12 text-center" data-testid="seller-products-empty"><Box className="mx-auto h-7 w-7 text-[#C85A32]" /><p className="mt-3 font-display text-xl">Your first object belongs here.</p><p className="mt-2 text-sm text-[#6B655B]">Add a listing to bring your studio work to the marketplace.</p></div>
          ) : (
            <div className="mt-5 space-y-3" data-testid="seller-product-list">
              {products.map((product) => (
                <article key={product.id} className="border border-[#E8E5DC] bg-[#FBFBF9] p-4 sm:p-6" data-testid={`seller-product-${product.id}`}>
                  <div className="flex flex-wrap items-start gap-4">
                    <img src={product.image} alt="" className="h-24 w-20 object-cover bg-[#F3F1EC]" />
                    <div className="min-w-[180px] flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-xl">{product.title}</h3>
                        <span className={`border px-2 py-1 font-mono text-[9px] uppercase tracking-[0.1em] ${product.active ? "border-[#C6D5C7] bg-[#EDF3ED] text-[#4E6B56]" : "border-[#D8D3C7] text-[#8C8479]"}`}>{product.active ? "Live" : "Paused"}</span>
                      </div>
                      <p className="mt-1 text-xs text-[#8C8479]">{product.category} · {product.edition}</p>
                      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 font-mono text-xs"><span>{money(product.price)}</span><span className={product.stock <= 3 ? "text-[#C85A32]" : "text-[#4E6B56]"}>{product.stock} in studio</span></div>
                    </div>
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" onClick={() => setEditingProduct(editingProduct === product.id ? null : product.id)} className="h-9 rounded-none px-3 font-mono text-[9px] uppercase tracking-[0.1em]" data-testid={`seller-edit-${product.id}`}>{editingProduct === product.id ? "Close editor" : "Edit details"}</Button>
                      <Button type="button" variant="outline" onClick={() => updateProduct.mutate({ id: product.id, payload: { active: !product.active } })} disabled={updateProduct.isPending} className="h-9 rounded-none px-3 font-mono text-[9px] uppercase tracking-[0.1em]" data-testid={`seller-toggle-${product.id}`}>{product.active ? "Pause" : "Publish"}</Button>
                    </div>
                  </div>
                  {editingProduct === product.id && (
                    <div className="mt-5 border-t border-[#E8E5DC] pt-5">
                      <ProductForm key={product.id} initial={fieldsFrom(product)} submitLabel="Save listing" pending={updateProduct.isPending} onSubmit={(payload) => updateProduct.mutate({ id: product.id, payload })} />
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="mt-14 border-t border-[#E8E5DC] pt-10" aria-labelledby="seller-orders-heading">
          <div className="flex items-end justify-between gap-4"><div><p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8C8479]">After the sale</p><h2 id="seller-orders-heading" className="mt-2 font-display text-3xl">Orders to fulfill</h2></div><Truck className="mb-1 h-6 w-6 text-[#C85A32]" /></div>
          {ordersQuery.isLoading ? (
            <div className="mt-5 border border-[#E8E5DC] bg-[#FBFBF9] p-8 text-sm text-[#6B655B]">Checking for paid orders…</div>
          ) : ordersQuery.isError ? (
            <div className="mt-5 border border-[#E8E5DC] bg-[#FBFBF9] p-8" role="alert">Your orders could not be loaded. <Button variant="outline" className="ml-3 rounded-none" onClick={() => void ordersQuery.refetch()}>Retry</Button></div>
          ) : orders.length === 0 ? (
            <div className="mt-5 border border-dashed border-[#D8D3C7] bg-[#FBFBF9] px-6 py-12 text-center" data-testid="seller-orders-empty"><PackageCheck className="mx-auto h-7 w-7 text-[#C85A32]" /><p className="mt-3 font-display text-xl">No paid orders yet.</p><p className="mt-2 text-sm text-[#6B655B]">When a buyer checks out with your work, fulfillment details will appear here.</p></div>
          ) : (
            <div className="mt-5 space-y-4" data-testid="seller-order-list">
              {orders.map((order) => {
                const next = nextFulfillment(order.fulfillment_status);
                return (
                  <article key={order.order_id} className="border border-[#E8E5DC] bg-[#FBFBF9] p-5 sm:p-7" data-testid={`seller-order-${order.order_id}`}>
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E8E5DC] pb-4">
                      <div><p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8C8479]">Order {order.order_id}</p><p className="mt-2 text-xs text-[#6B655B]">Paid · {new Date(order.created_at).toLocaleDateString()} · Deliver by {order.estimated_delivery}</p></div>
                      <span className="border border-[#D8D3C7] px-3 py-1 font-mono text-[9px] uppercase tracking-[0.12em]">{order.fulfillment_status}</span>
                    </div>
                    <div className="mt-5 grid gap-5 md:grid-cols-[1fr_0.8fr]">
                      <div>
                        <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#8C8479]">Ship to</p>
                        <p className="mt-2 text-sm">{order.buyer_name}</p>
                        <p className="mt-1 text-sm text-[#6B655B]">{order.shipping_address}, {order.shipping_city}</p>
                        <a href={`mailto:${order.buyer_email}`} className="mt-1 inline-block text-xs text-[#C85A32] underline underline-offset-2">{order.buyer_email}</a>
                        <ul className="mt-4 space-y-2">
                          {order.items.map((item) => <li key={item.product_id} className="flex justify-between gap-4 border-t border-[#EEECE6] pt-2 text-xs"><span>{item.title} <span className="text-[#8C8479]">× {item.quantity}</span></span><span className="font-mono">{money(item.unit_price * item.quantity)}</span></li>)}
                        </ul>
                      </div>
                      <div className="flex flex-col justify-between gap-4 bg-[#F3F1EC] p-4">
                        <div>
                          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#8C8479]">Fulfillment</p>
                          {order.tracking_number && <p className="mt-2 text-xs">Tracking · <span className="font-mono">{order.tracking_number}</span></p>}
                          {next === "shipped" && <label className="mt-4 block space-y-2 text-xs text-[#59534B]">Tracking number (optional)<Input value={trackingNumbers[order.order_id] ?? ""} onChange={(event) => setTrackingNumbers((current) => ({ ...current, [order.order_id]: event.target.value }))} placeholder="Carrier reference" maxLength={100} data-testid={`seller-tracking-${order.order_id}`} /></label>}
                        </div>
                        {next ? (
                          <Button type="button" disabled={updateFulfillment.isPending} onClick={() => updateFulfillment.mutate({ id: order.order_id, status: next, tracking_number: trackingNumbers[order.order_id] ?? "" })} className="h-10 rounded-none bg-[#1A1917] font-mono text-[9px] uppercase tracking-[0.12em] text-white hover:bg-[#C85A32]" data-testid={`seller-advance-${order.order_id}`}>Mark {next} <ArrowRight className="ml-2 h-4 w-4" /></Button>
                        ) : <p className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.12em] text-[#4E6B56]"><Check className="h-4 w-4" /> Delivered</p>}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
