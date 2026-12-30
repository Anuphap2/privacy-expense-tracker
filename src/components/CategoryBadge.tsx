import { Car, PawPrint, Receipt, ShoppingBag, Utensils } from "lucide-react";

interface CategoryVisual {
  bgVar: string;
  fgVar: string;
  icon: "food" | "travel" | "shop" | "bill" | "general";
}

const CATEGORY_MAP: Record<string, CategoryVisual> = {
  อาหาร: { bgVar: "var(--cat-food-bg)", fgVar: "var(--cat-food-fg)", icon: "food" },
  เดินทาง: { bgVar: "var(--cat-travel-bg)", fgVar: "var(--cat-travel-fg)", icon: "travel" },
  ช้อปปิ้ง: { bgVar: "var(--cat-shop-bg)", fgVar: "var(--cat-shop-fg)", icon: "shop" },
  บิล: { bgVar: "var(--cat-bill-bg)", fgVar: "var(--cat-bill-fg)", icon: "bill" },
  ทั่วไป: { bgVar: "var(--cat-general-bg)", fgVar: "var(--cat-general-fg)", icon: "general" },
};

export function getCategoryVisual(category: string): CategoryVisual {
  return CATEGORY_MAP[category] ?? CATEGORY_MAP["ทั่วไป"];
}

export function CategoryBadge({ category }: { category: string }) {
  const vis = getCategoryVisual(category);

  const Icon =
    vis.icon === "food"
      ? Utensils
      : vis.icon === "travel"
        ? Car
        : vis.icon === "shop"
          ? ShoppingBag
          : vis.icon === "bill"
            ? Receipt
            : PawPrint;

  return (
    <span
      style={{ backgroundColor: vis.bgVar, color: vis.fgVar }}
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{category}</span>
    </span>
  );
}
