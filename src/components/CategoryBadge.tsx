import {
  Banknote,
  Briefcase,
  Car,
  Gift,
  Heart,
  HelpCircle,
  Receipt,
  ShoppingBag,
  Users,
  Utensils,
  Wallet,
} from "lucide-react";

export interface CategoryVisual {
  bgVar: string;
  fgVar: string;
  icon:
    | "food"
    | "travel"
    | "shop"
    | "bill"
    | "health"
    | "salary"
    | "freelance"
    | "family"
    | "bonus"
    | "otherIncome"
    | "general";
}

const CATEGORY_MAP: Record<string, CategoryVisual> = {
  อาหาร: { bgVar: "var(--cat-food-bg)", fgVar: "var(--cat-food-fg)", icon: "food" },
  เดินทาง: { bgVar: "var(--cat-travel-bg)", fgVar: "var(--cat-travel-fg)", icon: "travel" },
  ช้อปปิ้ง: { bgVar: "var(--cat-shop-bg)", fgVar: "var(--cat-shop-fg)", icon: "shop" },
  บิล: { bgVar: "var(--cat-bill-bg)", fgVar: "var(--cat-bill-fg)", icon: "bill" },
  สุขภาพ: { bgVar: "var(--cat-health-bg)", fgVar: "var(--cat-health-fg)", icon: "health" },
  เงินเดือน: { bgVar: "var(--cat-income-bg)", fgVar: "var(--cat-income-fg)", icon: "salary" },
  ฟรีแลนซ์: { bgVar: "var(--cat-income-bg)", fgVar: "var(--cat-income-fg)", icon: "freelance" },
  ครอบครัวโอน: { bgVar: "var(--cat-income-bg)", fgVar: "var(--cat-income-fg)", icon: "family" },
  โบนัส: { bgVar: "var(--cat-income-bg)", fgVar: "var(--cat-income-fg)", icon: "bonus" },
  รายรับอื่น: { bgVar: "var(--cat-income-bg)", fgVar: "var(--cat-income-fg)", icon: "otherIncome" },
  ทั่วไป: { bgVar: "var(--cat-general-bg)", fgVar: "var(--cat-general-fg)", icon: "general" },
};

export function getCategoryVisual(category: string): CategoryVisual {
  return CATEGORY_MAP[category] ?? CATEGORY_MAP["ทั่วไป"];
}

function renderCategoryIcon(icon: CategoryVisual["icon"], className: string) {
  switch (icon) {
    case "food":
      return <Utensils className={className} aria-hidden="true" />;
    case "travel":
      return <Car className={className} aria-hidden="true" />;
    case "shop":
      return <ShoppingBag className={className} aria-hidden="true" />;
    case "bill":
      return <Receipt className={className} aria-hidden="true" />;
    case "health":
      return <Heart className={className} aria-hidden="true" />;
    case "salary":
      return <Banknote className={className} aria-hidden="true" />;
    case "freelance":
      return <Briefcase className={className} aria-hidden="true" />;
    case "family":
      return <Users className={className} aria-hidden="true" />;
    case "bonus":
      return <Gift className={className} aria-hidden="true" />;
    case "otherIncome":
      return <Wallet className={className} aria-hidden="true" />;
    default:
      return <HelpCircle className={className} aria-hidden="true" />;
  }
}

export function CategoryIconTile({
  category,
  size = "md",
}: {
  category: string;
  size?: "sm" | "md";
}) {
  const vis = getCategoryVisual(category);
  const boxClass = size === "sm" ? "h-8 w-8 rounded-lg" : "h-10 w-10 rounded-xl";
  const iconClass = size === "sm" ? "h-4 w-4" : "h-[18px] w-[18px]";
  return (
    <span
      style={{ backgroundColor: vis.bgVar, color: vis.fgVar }}
      className={`inline-flex shrink-0 items-center justify-center ${boxClass}`}
    >
      {renderCategoryIcon(vis.icon, iconClass)}
    </span>
  );
}

export function CategoryBadge({ category }: { category: string }) {
  const vis = getCategoryVisual(category);
  return (
    <span
      style={{ backgroundColor: vis.bgVar, color: vis.fgVar }}
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
    >
      {renderCategoryIcon(vis.icon, "h-3.5 w-3.5 shrink-0")}
      <span>{category}</span>
    </span>
  );
}
