"use client";

// The review's field: the formatting editor, loaded when a form first needs it, and a plain
// text box until then or if it can't be loaded.
import { useEffect, useRef, useState, type ReactNode } from "react";

type Editor = typeof import("./ReviewEditor").default;

/** Kept once loaded, so the next form has the editor at once. */
let loaded: Editor | null = null;

export function ReviewField({
  value,
  onChange,
  label,
  placeholder,
  className,
  textareaClassName,
  head,
}: {
  value: string;
  onChange(text: string): void;
  label: string;
  placeholder?: string;
  /** The text box's look, for both. */
  className: string;
  /** What only the plain text box needs. */
  textareaClassName: string;
  head: ReactNode;
}) {
  const [LoadedEditor, setEditor] = useState<Editor | null>(() => loaded);
  const [takeFocus, setTakeFocus] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (LoadedEditor) return;
    let mounted = true;
    void import("./ReviewEditor").then(
      (module) => {
        loaded = module.default;
        if (!mounted) return;
        setTakeFocus(document.activeElement === box.current);
        setEditor(() => module.default);
      },
      () => {}, // the text box stays, and works
    );
    return () => {
      mounted = false;
    };
  }, [LoadedEditor]);

  if (LoadedEditor) {
    return (
      <LoadedEditor value={value} onChange={onChange} label={label} placeholder={placeholder} className={className} head={head} autoFocus={takeFocus} />
    );
  }
  return (
    <>
      <div className="mb-1.5">{head}</div>
      <textarea
        ref={box}
        className={className + " " + textareaClassName}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        placeholder={placeholder}
      />
    </>
  );
}
