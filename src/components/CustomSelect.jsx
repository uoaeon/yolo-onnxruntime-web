import { memo, useState, useRef, useEffect, useCallback } from "react";

const CustomSelect = memo(function CustomSelect({
  value,
  onChange,
  options,
  className = "",
  optionClassName = "",
  disabled = false,
  placeholder = "",
  renderTrigger,
}) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const triggerRef = useRef(null);
  const dropdownRef = useRef(null);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0, origin: "top" });

  const openDropdown = useCallback(() => {
    if (disabled) return;
    if (triggerRef.current) {
      const r = triggerRef.current.getBoundingClientRect();
      const dropdownH = Math.min(options.length * 40 + 8, 240);
      const spaceBelow = window.innerHeight - r.bottom;
      const flip = spaceBelow < dropdownH && r.top > dropdownH;
      const minW = Math.max(r.width, 120); // at least 120px
      const left = Math.min(r.left, window.innerWidth - minW - 16);
      setPos({
        top: flip ? r.top - dropdownH - 4 : r.bottom + 4,
        left,
        width: r.width,
        origin: flip ? "bottom" : "top",
      });
    }
    setOpen(true);
  }, [disabled, options.length]);

  const closeDropdown = useCallback(() => {
    if (!open) return;
    setClosing(true);
    setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, 150);
  }, [open]);

  // Close on outside click
  useEffect(() => {
    if (!open || closing) return;
    const handler = (e) => {
      if (triggerRef.current?.contains(e.target)) return;
      if (dropdownRef.current?.contains(e.target)) return;
      closeDropdown();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open, closing, closeDropdown]);

  // Reposition on resize/scroll
  useEffect(() => {
    if (!open) return;
    const recalc = () => {
      if (triggerRef.current) {
        const r = triggerRef.current.getBoundingClientRect();
        const dropdownH = Math.min(options.length * 40 + 8, 240);
        const spaceBelow = window.innerHeight - r.bottom;
        const flip = spaceBelow < dropdownH && r.top > dropdownH;
        const minW = Math.max(r.width, 120);
        const left = Math.min(r.left, window.innerWidth - minW - 16);
        setPos({
          top: flip ? r.top - dropdownH - 4 : r.bottom + 4,
          left,
          width: r.width,
          origin: flip ? "bottom" : "top",
        });
      }
    };
    window.addEventListener("resize", recalc);
    window.addEventListener("scroll", recalc, true);
    return () => {
      window.removeEventListener("resize", recalc);
      window.removeEventListener("scroll", recalc, true);
    };
  }, [open, options.length]);

  const selectedLabel = options.find(o => o.value === value)?.label || placeholder || value;
  // closing 时立即翻转 isActive 触发过渡，而非等 setTimeout 完毕
  const isActive = open && !closing;
  const chevronClass = `w-4 h-4 ml-2 shrink-0 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => open ? closeDropdown() : openDropdown()}
        className={`${className} ${renderTrigger ? "" : "flex items-center justify-between text-left"}`}
        disabled={disabled}
      >
        {renderTrigger ? renderTrigger(selectedLabel, open) : (
          <>
            <span className="truncate">{selectedLabel}</span>
            <svg className={chevronClass} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </>
        )}
      </button>
      <div
        ref={dropdownRef}
        className={`fixed z-[300] max-h-60 overflow-y-auto overflow-x-hidden rounded-lg bg-gray-800 border border-gray-600 shadow-2xl py-1 transition-[opacity,transform] duration-150 ease-out ${
          pos.origin === "bottom" ? "origin-bottom" : "origin-top"
        } ${
          isActive ? "opacity-100 scale-y-100" : "opacity-0 scale-y-95 pointer-events-none"
        }`}
        style={{ top: pos.top, left: pos.left, minWidth: pos.width || undefined, maxWidth: `calc(100vw - 32px)` }}
      >
        {options.map((opt) => (
          <div
            key={opt.value}
            className={`overflow-x-auto px-3 py-2 text-sm cursor-pointer transition-colors whitespace-nowrap ${
              opt.value === value
                ? "bg-violet-500/20 text-violet-200"
                : `text-gray-200 hover:bg-gray-700 ${optionClassName}`
            }`}
            onClick={() => {
              onChange(opt.value);
              closeDropdown();
            }}
          >
            {opt.label}
          </div>
        ))}
      </div>
    </div>
  );
});

export default CustomSelect;
