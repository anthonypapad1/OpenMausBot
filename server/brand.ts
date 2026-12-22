export interface Brand {
  name: string;
}

export const DEFAULT_BRAND: Brand = { name: "Corso" };
/** The product's name wherever a person reads it. */
export const PRODUCT_NAME = "Corso";

/** What `GET /api/brand` answers. */
export interface BrandStatus {
  brand: Brand;
  source: "default";
}

export const BRAND_STATUS: BrandStatus = { brand: DEFAULT_BRAND, source: "default" };

export function productName(): string {
  return PRODUCT_NAME;
}
