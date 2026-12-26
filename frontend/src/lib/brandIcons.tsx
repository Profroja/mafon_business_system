import { Building2, Car, Cpu, Hammer, HardHat, Package, Pill, Shirt, ShoppingCart, Smartphone, Store, Utensils, Wrench, type LucideIcon } from 'lucide-react'

/** Icons a company can pick for its logo (Settings → Company Information). */
export const BRAND_ICONS: Record<string, LucideIcon> = {
  hardware: Wrench,
  hammer: Hammer,
  construction: HardHat,
  building: Building2,
  phone: Smartphone,
  electronics: Cpu,
  shop: Store,
  supermarket: ShoppingCart,
  wholesale: Package,
  pharmacy: Pill,
  clothes: Shirt,
  cars: Car,
  food: Utensils,
}

export const brandIcon = (key: string | undefined): LucideIcon => BRAND_ICONS[key ?? ''] ?? Wrench
