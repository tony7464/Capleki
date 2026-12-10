import { useLayoutEffect, useRef } from "react";
import { Input } from "../components/Field";
import { typedSlug } from "./siteUtils";

// A box for a site's or a page's address. What is typed is tidied as it is typed (lower
// case, a hyphen for a space), and the cursor stays where it was, so a letter typed in
// the middle is followed by the next one.
export default function AddressInput({ value, onValue, ...props }) {
  const box = useRef(null);
  const caret = useRef(null);

  useLayoutEffect(() => {
    if (caret.current !== null) box.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  return (
    <Input
      {...props}
      ref={box}
      value={value}
      maxLength={40}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      onChange={(event) => {
        const { value: typed, selectionStart } = event.target;
        const tidied = typedSlug(typed);
        // Tidying puts the cursor at the end. Put it back after as much text as was before it.
        if (tidied !== typed && selectionStart !== null && selectionStart < typed.length) {
          caret.current = typedSlug(typed.slice(0, selectionStart)).length;
        }
        onValue(tidied);
      }}
    />
  );
}
