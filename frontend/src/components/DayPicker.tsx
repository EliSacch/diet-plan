import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import { t } from "../i18n";

import "./DayPicker.css";

type DayPickerProps = {
  days: string[];
  value: number;
  onChange: (index: number) => void;
};

function optionId(listId: string, index: number) {
  return `${listId}-${index}`;
}

export default function DayPicker({ days, value, onChange }: DayPickerProps) {
  const labelId = useId();
  const buttonId = useId();
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(value);
  const selected = days[value];

  useEffect(() => {
    if (!open) {
      return;
    }
    function closeOnOutside(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [open]);

  function openList() {
    setActive(value);
    setOpen(true);
  }

  function choose(index: number) {
    if (index !== value) {
      onChange(index);
    }
    setOpen(false);
  }

  function moveActive(next: number) {
    setActive(Math.min(Math.max(next, 0), days.length - 1));
  }

  function onButtonKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        setOpen(false);
      }
      return;
    }

    if (event.key === "Tab") {
      setOpen(false);
      return;
    }

    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Enter" ||
      event.key === " "
    ) {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        choose(active);
        return;
      }
      moveActive(active + (event.key === "ArrowDown" ? 1 : -1));
      return;
    }

    if (!open) {
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      setActive(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setActive(days.length - 1);
    }
  }

  return (
    <div className="day-picker">
      <label id={labelId} htmlFor={buttonId}>
        {t("DAY")}
      </label>
      <div className="day-picker-select" ref={rootRef}>
        <button
          id={buttonId}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open ? optionId(listId, active) : undefined}
          onClick={() => (open ? setOpen(false) : openList())}
          onKeyDown={onButtonKeyDown}
        >
          {selected}
        </button>
        <div
          id={listId}
          className="day-picker-options"
          role="listbox"
          tabIndex={-1}
          aria-labelledby={labelId}
          hidden={!open}
          onMouseDown={(event) => event.preventDefault()}
        >
          {days.map((day, index) => (
            <div
              key={day}
              id={optionId(listId, index)}
              role="option"
              tabIndex={-1}
              aria-selected={index === value}
              data-active={index === active ? "true" : undefined}
              onClick={() => choose(index)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  choose(index);
                }
              }}
            >
              {day}
            </div>
          ))}
        </div>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </div>
    </div>
  );
}
