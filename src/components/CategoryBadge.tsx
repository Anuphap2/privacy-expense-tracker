import {
  ArrowLeftRight,
  Banknote,
  Briefcase,
  Car,
  Gift,
  Heart,
  HelpCircle,
  Receipt,
  ShoppingBag,
  Tag,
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
    | "transfer"
    | "general"
    | "pending";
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
  โอนเอง: { bgVar: "var(--cat-transfer-bg)", fgVar: "var(--cat-transfer-fg)", icon: "transfer" },
  ทั่วไป: { bgVar: "var(--cat-general-bg)", fgVar: "var(--cat-general-fg)", icon: "general" },
  รอจัดหมวด: { bgVar: "var(--warn-tint)", fgVar: "var(--warn)", icon: "pending" },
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
    case "transfer":
      return <ArrowLeftRight className={className} aria-hidden="true" />;
    case "pending":
      return <HelpCircle className={className} aria-hidden="true" />;
    default:
      return <Tag className={className} aria-hidden="true" />;
  }
}

export function CategoryIcon({
  category,
  className,
  tinted = false,
}: {
  category: string;
  className: string;
  tinted?: boolean;
}) {
  const visual = getCategoryVisual(category);
  return (
    <span className="inline-flex shrink-0 items-center justify-center" style={tinted ? { color: visual.fgVar } : undefined}>
      {renderCategoryIcon(visual.icon, className)}
    </span>
  );
}

export function CategoryIconTile({ category, size = "md" }: { category: string; size?: "sm" | "md" }) {
  const visual = getCategoryVisual(category);
  return (
    <span
      style={{ backgroundColor: visual.bgVar, color: visual.fgVar }}
      className={`cat-tile inline-flex shrink-0 items-center justify-center rounded-[14px] ${
        size === "sm" ? "h-9 w-9" : "h-11 w-11"
      }`}
    >
      {renderCategoryIcon(visual.icon, size === "sm" ? "h-[18px] w-[18px]" : "h-5 w-5")}
    </span>
  );
}
