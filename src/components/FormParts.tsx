import { useRef, type ChangeEvent } from "react";
import { getCategoriesForType, type EntryMode, type TransactionType } from "../types";
import { formatAmountInput } from "../lib/format";
import { CategoryIcon } from "./CategoryBadge";

interface TypeSwitchProps<T extends EntryMode = TransactionType> {
  value: T;
  disabled?: boolean;
  showTransfer?: boolean;
  onChange: (type: T) => void;
}

export function TypeSwitch<T extends EntryMode = TransactionType>({
  value,
  disabled,
  showTransfer = false,
  onChange,
}: TypeSwitchProps<T>) {
  return (
    <div className="seg" role="group" aria-label="ประเภทรายการ">
      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === "expense"}
        onClick={() => onChange("expense" as T)}
      >
        รายจ่าย
      </button>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === "income"}
        onClick={() => onChange("income" as T)}
      >
        รายรับ
      </button>
      {showTransfer && (
        <button
          type="button"
          disabled={disabled}
          aria-pressed={value === "transfer"}
          onClick={() => onChange("transfer" as T)}
        >
          โอนเอง
        </button>
      )}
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
      {getCategoriesForType(type).map((category) => {
        const selected = value === category;
        return (
          <button
            key={category}
            type="button"
            disabled={disabled}
            onClick={() => onChange(category)}
            aria-pressed={selected}
            className="chip"
          >
            <CategoryIcon
              category={category}
              tinted={!selected}
              className="h-[18px] w-[18px] shrink-0"
            />
            {category}
          </button>
        );
      })}
    </div>
  );
}

interface AmountInputProps {
  id: string;
  value: string;
  onChange: (formatted: string) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  autoFocus?: boolean;
  size?: "lg" | "md";
}

/**
 * Currency input with live thousands commas (e.g. 12,500.50) and stable caret position.
 */
export function AmountInput({
  id,
  value,
  onChange,
  placeholder = "0",
  disabled,
  required,
  autoFocus,
  size = "md",
}: AmountInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const raw = event.target.value;
    const caret = event.target.selectionStart ?? raw.length;
    const atEnd = caret >= raw.length;
    const formatted = formatAmountInput(raw);
    onChange(formatted);

    // Avoid calling setSelectionRange when typing at the end: on Android WebView,
    // programmatic selection updates force an IME IPC roundtrip on every single keystroke.
    if (atEnd) return;

    const nonCommaBeforeCaret = raw.slice(0, caret).replace(/[^\d.]/g, "").length;
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el || document.activeElement !== el) return;
      let seen = 0;
      let nextPos = formatted.length;
      for (let i = 0; i < formatted.length; i += 1) {
        if (seen >= nonCommaBeforeCaret) {
          nextPos = i;
          break;
        }
        if (formatted[i] !== ",") {
          seen += 1;
        }
      }
      try {
        el.setSelectionRange(nextPos, nextPos);
      } catch {
        // ignore if input lost focus
      }
    });
  }

  const height = size === "lg" ? 68 : 58;
  const fontSize = size === "lg" ? 34 : 26;
  // Avoid slamming open the mobile soft keyboard mid-modal animation; only autofocus with a physical keyboard/pointer.
  const shouldAutoFocus =
    Boolean(autoFocus) &&
    typeof window !== "undefined" &&
    window.matchMedia("(pointer: fine)").matches;

  return (
    <div className="relative flex items-center">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-4 font-bold text-[var(--text-muted)]"
        style={{ fontSize: size === "lg" ? 24 : 20 }}
      >
        ฿
      </span>
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        autoFocus={shouldAutoFocus}
        required={required}
        disabled={disabled}
        value={value}
        onChange={handleChange}
        placeholder={placeholder}
        className="field tracking-tight"
        style={{ height, fontSize, fontWeight: 700, paddingLeft: size === "lg" ? 40 : 36 }}
      />
    </div>
  );
}
