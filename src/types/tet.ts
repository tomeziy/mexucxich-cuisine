export type TetPriceTier = 'preorder' | 'tet';

export type TetDeliveryMethod = 'delivery' | 'pickup_doi_can' | 'pickup_long_bien';

export interface TetMenuVariant {
  id: string;
  label: string;
  preorderPrice: number;
  tetPrice: number;
}

export interface TetMenuItem {
  id: string;
  stt: number;
  name: string;
  category: string;
  unit: string;
  preorderPrice: number;
  tetPrice: number;
  description: string;
  imageUrl: string;
  emoji: string;
  variants?: TetMenuVariant[];
  isActive: boolean;
  isSoldOut: boolean;
  updatedAt?: string;
}

export interface TetDeliveryDateOption {
  lunar: string;
  solar: string;
  weekday: string;
  note?: string;
  enabled: boolean;
}

export interface TetStoreConfig {
  campaignTitle: string;
  subtitle: string;
  hotline: string;
  facebookUrl: string;
  logoUrl?: string;
  activePriceTier: TetPriceTier;
  preorderNote: string;
  isOpen: boolean;
  depositPercent: number;
  bankCode: string;
  bankAccount: string;
  bankAccountName: string;
  bankNote: string;
  deliveryDates: TetDeliveryDateOption[];
  timeSlots: string[];
  categories?: string[];
  freeShipThreshold?: number;
  shipPolicyNote?: string;
  updatedAt?: string;
}

export interface TetPreorderItem {
  itemId: string;
  stt: number;
  name: string;
  variantId?: string;
  variantLabel?: string;
  unit: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  note?: string;
}

export type TetPreorderStatus =
  | 'new'
  | 'confirmed'
  | 'deposited'
  | 'pushed_to_pos'
  | 'cancelled';

export interface TetPreorder {
  id: string;
  createdAt: string;
  updatedAt?: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  deliveryDateLunar: string;
  deliveryDateSolar: string;
  deliveryTimeSlot: string;
  deliveryMethod?: TetDeliveryMethod;
  editToken?: string;
  linkedCustomerId?: string;
  items: TetPreorderItem[];
  priceTier: TetPriceTier;
  subtotal: number;
  depositAmount: number;
  depositPaid: boolean;
  paymentPreference: 'deposit' | 'full' | 'cod';
  note: string;
  status: TetPreorderStatus;
  linkedPosOrderId?: string;
}
