export interface Product {
  id: string;
  title: string;
  category: string;
  price: number;
  rating: number;
  reviews_count: number;
  edition: string;
  stock: number;
  image: string;
  materials: string;
  dimensions: string;
  description: string;
  featured: boolean;
  seller_id: string;
  seller_name: string;
  active: boolean;
}

export interface Account {
  id: string;
  display_name: string;
  email: string;
  role: "buyer" | "seller";
  store_name: string | null;
  created_at: string;
}

export interface OrderItem {
  product_id: string;
  quantity: number;
  unit_price: number;
  title: string;
  image: string;
}

export interface CartItem extends Product {
  quantity: number;
}

export interface ShippingDetails {
  name: string;
  email: string;
  address: string;
  city: string;
  shipping_method: "standard" | "express";
}

export interface OrderCreate {
  items: Array<{
    product_id: string;
    quantity: number;
  }>;
  shipping_details: ShippingDetails;
  promo_code?: string;
}

export interface OrderResponse {
  order_id: string;
  status: "pending_payment" | "paid" | "processing" | "shipped" | "delivered" | "expired";
  estimated_delivery: string;
  total_amount: number;
  created_at: string;
}

export interface BuyerOrder extends OrderResponse {
  items: OrderItem[];
  payment_status: "pending_payment" | "paid" | "expired";
  fulfillments: Array<{
    seller_name: string;
    status: "paid" | "processing" | "shipped" | "delivered";
    tracking_number: string | null;
  }>;
}

export interface SellerOrder {
  order_id: string;
  payment_status: "paid";
  fulfillment_status: "paid" | "processing" | "shipped" | "delivered";
  tracking_number: string | null;
  created_at: string;
  estimated_delivery: string;
  buyer_name: string;
  buyer_email: string;
  shipping_address: string;
  shipping_city: string;
  items: OrderItem[];
}

export interface CheckoutSessionResponse {
  order_id: string;
  status: "pending_payment";
  checkout_url: string;
}