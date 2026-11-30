import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, PackageCheck, ShoppingBag, UserRound } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { apiGet } from "@/lib/api";
import { endSession } from "@/lib/session";
import { useAuth } from "@/lib/authContext";
import type { BuyerOrder } from "@/lib/types";

const money = (amount: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);

function statusLabel(status: string) {
  return status.replaceAll("_", " ");
}

export default function AccountPage() {
  const { user } = useAuth();
  const ordersQuery = useQuery({
    queryKey: ["buyer", "orders", user?.id],
    queryFn: () => apiGet<BuyerOrder[]>("/orders/mine"),
    enabled: Boolean(user),
  });

  return (
    <main className="paper-grain min-h-svh bg-[#F9F8F5] text-[#1A1917]" data-testid="buyer-account-page">
      <header className="border-b border-[#E8E5DC] bg-[#FBFBF9]">
        <div className="mx-auto flex h-[76px] max-w-6xl items-center justify-between px-5 sm:px-8">
          <Link to="/" className="font-display text-xl tracking-[0.08em]">ATELIER KIN</Link>
          <button type="button" onClick={() => void endSession("/")} className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#6B655B] hover:text-[#C85A32]" data-testid="account-signout-button">Sign out</button>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
        <Link to="/" className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#8C8479] hover:text-[#C85A32]"><ArrowLeft className="h-4 w-4" /> Continue browsing</Link>
        <section className="mt-8 grid gap-8 border-b border-[#E8E5DC] pb-10 md:grid-cols-[1fr_auto] md:items-end">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#C85A32]">Your Atelier Kin</p>
            <h1 className="mt-3 font-display text-4xl sm:text-5xl">Welcome, {user?.display_name}.</h1>
            <p className="mt-3 text-sm text-[#6B655B]">{user?.email}</p>
          </div>
          <div className="flex items-center gap-3 border border-[#E8E5DC] bg-[#FBFBF9] px-5 py-4">
            <UserRound className="h-5 w-5 text-[#C85A32]" />
            <div><p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#8C8479]">Account</p><p className="mt-1 text-sm">Buyer profile</p></div>
          </div>
        </section>

        <section className="mt-10" aria-labelledby="order-history-heading">
          <div className="flex items-end justify-between gap-4">
            <div><p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#8C8479]">Made for you</p><h2 id="order-history-heading" className="mt-2 font-display text-3xl">Order history</h2></div>
            <ShoppingBag className="mb-1 h-6 w-6 text-[#C85A32]" />
          </div>
          {ordersQuery.isLoading ? (
            <div className="mt-7 border border-[#E8E5DC] bg-[#FBFBF9] p-8 text-sm text-[#6B655B]" data-testid="buyer-orders-loading">Gathering your order details…</div>
          ) : ordersQuery.isError ? (
            <div className="mt-7 border border-[#E8E5DC] bg-[#FBFBF9] p-8" role="alert" data-testid="buyer-orders-error"><p>We couldn’t load your orders.</p><Button variant="outline" className="mt-4 rounded-none" onClick={() => void ordersQuery.refetch()}>Try again</Button></div>
          ) : ordersQuery.data?.length ? (
            <div className="mt-7 space-y-4" data-testid="buyer-order-list">
              {ordersQuery.data.map((order) => (
                <article key={order.order_id} className="border border-[#E8E5DC] bg-[#FBFBF9] p-5 sm:p-7" data-testid={`buyer-order-${order.order_id}`}>
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E8E5DC] pb-4">
                    <div><p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8C8479]">Order {order.order_id}</p><p className="mt-2 text-xs text-[#6B655B]">Placed {new Date(order.created_at).toLocaleDateString()} · Estimated arrival {order.estimated_delivery}</p></div>
                    <div className="text-right"><span className="inline-flex items-center gap-2 border border-[#D8D3C7] px-3 py-1 font-mono text-[9px] uppercase tracking-[0.12em]"><PackageCheck className="h-3.5 w-3.5 text-[#C85A32]" />{statusLabel(order.status)}</span><p className="mt-2 font-mono text-sm">{money(order.total_amount)}</p></div>
                  </div>
                  <ul className="mt-4 divide-y divide-[#EEECE6]">
                    {order.items.map((item) => (
                      <li key={item.product_id} className="flex items-center gap-4 py-3">
                        <img src={item.image} alt="" className="h-14 w-12 object-cover bg-[#F3F1EC]" />
                        <div className="min-w-0 flex-1"><p className="truncate text-sm">{item.title}</p><p className="mt-1 font-mono text-[10px] text-[#8C8479]">Quantity {item.quantity}</p></div>
                        <p className="font-mono text-xs">{money(item.unit_price * item.quantity)}</p>
                      </li>
                    ))}
                  </ul>
                  {order.fulfillments.length > 0 && (
                    <div className="mt-4 border-t border-[#E8E5DC] pt-4" data-testid={`buyer-fulfillment-${order.order_id}`}>
                      <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#8C8479]">Studio dispatch</p>
                      <ul className="mt-2 space-y-2">
                        {order.fulfillments.map((fulfillment, index) => (
                          <li key={`${fulfillment.seller_name}-${index}`} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span>{fulfillment.seller_name} · {statusLabel(fulfillment.status)}</span>
                            {fulfillment.tracking_number && <span className="font-mono text-[#6B655B]">Tracking · {fulfillment.tracking_number}</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="mt-7 border border-dashed border-[#D8D3C7] bg-[#FBFBF9] px-6 py-14 text-center" data-testid="buyer-orders-empty">
              <ShoppingBag className="mx-auto h-7 w-7 text-[#C85A32]" />
              <h3 className="mt-4 font-display text-2xl">Your collection starts here.</h3>
              <p className="mt-2 text-sm text-[#6B655B]">Once you find something you love, your orders will appear here.</p>
              <Button render={<Link to="/" />} className="mt-6 h-11 rounded-none bg-[#1A1917] px-5 font-mono text-[10px] uppercase tracking-[0.14em] text-white hover:bg-[#C85A32]">Explore the collection <ArrowRight className="ml-2 h-4 w-4" /></Button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
