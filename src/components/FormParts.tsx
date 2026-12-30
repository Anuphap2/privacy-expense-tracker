import { getCategoriesForType, type TransactionType } from "../types";
import { CategoryIcon } from "./CategoryBadge";

interface TypeSwitchProps {
  value: TransactionType;
  disabled?: boolean;
  onChange: (type: TransactionType) => void;
}

export function TypeSwitch({ value, disabled, onChange }: TypeSwitchProps) {
  return (
    <div className="seg" role="group" aria-label="ประเภทรายการ">
      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === "expense"}
        onClick={() => onChange("expense")}
      >
        รายจ่าย
      </button>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === "income"}
        onClick={() => onChange("income")}
      >
        รายรับ
      </button>
    </div>
  );
}

interface CategoryPickerProps {
  type: TransactionType;
  /** null while no category has been chosen yet */
  value: string | null;
  disabled?: boolean;
  onChange: (category: string) => void;
}

export function CategoryPicker({ type, value, disabled, onChange }: CategoryPickerProps) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="เลือกหมวดหมู่">
      {getCategoriesForType(type).map((category) => (
        <button
          key={category}
          type="button"
          disabled={disabled}
          onClick={() => onChange(category)}
          aria-pressed={value === category}
          className="chip"
        >
          <CategoryIcon category={category} className="h-[18px] w-[18px] shrink-0" />
          {category}
        </button>
      ))}
    </div>
  );
}
