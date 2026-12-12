import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { parseFiniteIntegerInput } from '@/utils/number';

interface IntegerSettingInputProps {
  id: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

export function IntegerSettingInput({ id, value, min, max, onChange }: IntegerSettingInputProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = draft !== null;
  return (
    <>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        step={1}
        value={draft ?? String(value)}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-error` : undefined}
        onChange={(event) => {
          const raw = event.currentTarget.value;
          const number = parseFiniteIntegerInput(raw);
          if (number === null || number < min || number > max) {
            setDraft(raw);
            return;
          }
          setDraft(null);
          onChange(number);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setDraft(null);
        }}
        className="w-full theme-input tabular-nums"
      />
      {invalid && (
        <p
          id={`${id}-error`}
          role="alert"
          className="mt-1 text-xs"
          style={{ color: 'var(--accent-danger)' }}
        >
          {t('options.numberRange', { min, max })}
        </p>
      )}
    </>
  );
}
