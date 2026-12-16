export interface Product {
  id: string;
  name: string;
  category: string;
  unit: string;
  price: number;
  cost: number;
  stock: number;
  image: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  phone2?: string;
  address: string;
  extraAddresses?: string[];
  debt: number;
  totalSpent?: number;
  orderCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface OrderItem {
  productId: string;
  name: string;
  unit: string;
  price: number;
  originalPrice?: number;
  cost: number;
  qty: number;
  image: string;
}

export interface CartItem extends OrderItem {}

export type OrderType = 'direct' | 'delivery';
export type OrderStatus = 'preparing' | 'delivering' | 'completed' | 'cancelled';
export type PaymentMethod = 'cash' | 'transfer' | 'debt' | 'partial';

export interface Order {
  id: string;
  createdAt: string;
  updatedAt?: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  orderType: OrderType;
  status: OrderStatus;
  items: OrderItem[];
  subtotal: number;
  discountType: 'cash' | 'percent';
  discountValue: number;
  discountAmount: number;
  shippingFee: number;
  shippingNote?: string;
  total: number;
  paymentMethod: PaymentMethod;
  cashGiven?: number;
  change?: number;
  paidAmount: number;
  debtAmount: number;
}

export interface DebtPayment {
  id: string;
  customerId: string;
  customerName: string;
  amount: number;
  paymentMethod: 'cash' | 'transfer';
  note?: string;
  createdAt: string;
  updatedAt?: string;
}

export type PaperSize = 'k80' | 'k57' | 'a5' | 'a4';
export type PrintFontSize = 'small' | 'medium' | 'large';
export type PrintCopies = 1 | 2;
export type DeliveryCalloutSize = 'standard_large' | 'extra_large';

export interface ReceiptSettings {
  storeName: string;
  storeSubtitle: string;
  address: string;
  hotline: string;
  facebook?: string;
  footerMessage: string;
  paperSize: PaperSize;
  fontSize?: PrintFontSize;
  deliveryCalloutSize?: DeliveryCalloutSize;
  fontFamily?: 'plus_jakarta' | 'arial' | 'system';
  printCopies?: PrintCopies;
  bankCode: string;
  bankAccount: string;
  bankAccountName: string;
  bankNote?: string;
  showLogo: boolean;
  showStaff: boolean;
  showCustomer: boolean;
  showVietQR: boolean;
  showOrderType?: boolean;
  showPaymentMethod?: boolean;
  showDebtInfo?: boolean;
  logoUrl?: string;
}

export interface CloudConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  autoSync: boolean;
  lastSyncedAt?: string;
}

export * from './tet';
