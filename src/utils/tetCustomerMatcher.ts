import type { Customer } from '../types/index.ts';
import type { TetPreorder } from '../types/tet.ts';
import { getAllCustomerAddresses, isAddressMatching } from './addressUtils.ts';
import { isGenericCustomerName } from './customerSentinel.ts';
import { isPhoneMatching } from './excel.ts';
import { removeVietnameseTones } from './vietnamese.ts';

export type TetCustomerMatchType = 'linked' | 'exact_phone' | 'possible_name' | 'none';

export interface TetCustomerMatchResult {
  matchType: TetCustomerMatchType;
  autoMatchedCustomer: Customer | null;
  phoneMatches: Customer[];
  nameMatches: Customer[];
}

export interface TetCustomerFieldDiffs {
  hasNewPhone: boolean;
  hasNewAddress: boolean;
  hasDifferentName: boolean;
}

/**
 * Resolve an incoming public Tết pre-order against the store's POS Customer CRM.
 * Runs exclusively on authenticated POS screens (`TetAdminPage`), never on the public storefront.
 */
export function resolveTetPreorderCustomer(
  preorder: Pick<TetPreorder, 'linkedCustomerId' | 'customerName' | 'customerPhone'>,
  customers: Customer[]
): TetCustomerMatchResult {
  if (!preorder || !Array.isArray(customers) || customers.length === 0) {
    return {
      matchType: 'none',
      autoMatchedCustomer: null,
      phoneMatches: [],
      nameMatches: [],
    };
  }

  const rawPhone = String(preorder.customerPhone || '').trim();
  const cleanName = removeVietnameseTones(String(preorder.customerName || '').normalize('NFC').trim());
  const isGenericInput = !cleanName || isGenericCustomerName(preorder.customerName || '');

  const phoneMatches = rawPhone
    ? customers.filter(
        c =>
          (c.phone && isPhoneMatching(c.phone, rawPhone)) ||
          (c.phone2 && isPhoneMatching(c.phone2, rawPhone))
      )
    : [];

  const phoneMatchIdSet = new Set(phoneMatches.map(c => c.id));

  const nameTokens = cleanName.split(/\s+/).filter(Boolean);
  const nameMatches = !isGenericInput
    ? customers.filter(c => {
        if (phoneMatchIdSet.has(c.id)) return false;
        if (isGenericCustomerName(c.name)) return false;
        const cClean = removeVietnameseTones(String(c.name || '').normalize('NFC').trim());
        if (!cClean) return false;
        if (cClean === cleanName) return true;
        // Exact multi-token bidirectional containment for cases like "Lan Hương" vs "Chị Lan Hương"
        if (nameTokens.length >= 2) {
          const cTokens = cClean.split(/\s+/).filter(Boolean);
          if (cTokens.length >= 2 && (cClean.includes(cleanName) || cleanName.includes(cClean))) {
            return true;
          }
        }
        return false;
      })
    : [];

  if (preorder.linkedCustomerId) {
    const explicitlyLinked = customers.find(c => c.id === preorder.linkedCustomerId) || null;
    if (explicitlyLinked) {
      return {
        matchType: 'linked',
        autoMatchedCustomer: explicitlyLinked,
        phoneMatches,
        nameMatches,
      };
    }
  }

  if (phoneMatches.length > 0) {
    return {
      matchType: 'exact_phone',
      autoMatchedCustomer: phoneMatches[0],
      phoneMatches,
      nameMatches,
    };
  }

  if (nameMatches.length > 0) {
    return {
      matchType: 'possible_name',
      autoMatchedCustomer: null,
      phoneMatches,
      nameMatches,
    };
  }

  return {
    matchType: 'none',
    autoMatchedCustomer: null,
    phoneMatches: [],
    nameMatches: [],
  };
}

/**
 * Inspect whether a linked POS customer lacks the phone or home address entered on the Tết form.
 * Self-pickup orders never suggest saving the pickup hub name as a customer home address.
 */
export function analyzeCustomerFieldDiffs(
  preorder: Pick<TetPreorder, 'customerName' | 'customerPhone' | 'customerAddress' | 'deliveryMethod'>,
  customer: Customer | null | undefined
): TetCustomerFieldDiffs {
  if (!customer) {
    return { hasNewPhone: false, hasNewAddress: false, hasDifferentName: false };
  }

  const cleanPrePhone = String(preorder.customerPhone || '').replace(/\D/g, '');
  const matchesPhone1 = customer.phone ? isPhoneMatching(customer.phone, preorder.customerPhone) : false;
  const matchesPhone2 = customer.phone2 ? isPhoneMatching(customer.phone2, preorder.customerPhone) : false;
  const hasNewPhone = Boolean(cleanPrePhone.length >= 8 && !matchesPhone1 && !matchesPhone2);

  const isPickup =
    preorder.deliveryMethod === 'pickup_doi_can' ||
    preorder.deliveryMethod === 'pickup_long_bien';
  const rawAddr = String(preorder.customerAddress || '').trim();
  const isPickupString =
    !rawAddr ||
    rawAddr.toLowerCase().startsWith('tự qua lấy');

  let hasNewAddress = false;
  if (!isPickup && !isPickupString) {
    const existingAddrs = getAllCustomerAddresses(customer);
    hasNewAddress = !existingAddrs.some(addr => isAddressMatching(addr, rawAddr));
  }

  const preNameClean = removeVietnameseTones(String(preorder.customerName || '').trim());
  const custNameClean = removeVietnameseTones(String(customer.name || '').trim());
  const hasDifferentName = Boolean(preNameClean && custNameClean && preNameClean !== custNameClean);

  return { hasNewPhone, hasNewAddress, hasDifferentName };
}
