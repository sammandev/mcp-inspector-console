import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/client/components/ui/select";

export type StyledSelectOption = { value: string; label: string; disabled?: boolean };

export function StyledSelect({
  label,
  value,
  options,
  onValueChange,
  placeholder,
  disabled,
  id,
  testId,
  className = "w-full",
}: {
  label: string;
  value: string;
  options: readonly StyledSelectOption[];
  onValueChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  testId?: string;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger id={id} aria-label={label} data-testid={testId} className={className} placeholder={placeholder} />
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} label={option.label} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
