import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import ErrorMessage from "../../components/ErrorMessage";
import { FormActions, Input } from "../../components/Field";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { fieldError } from "./editorBits";

// Adding a page: only its name is asked for.
export default function AddPageDialog({ site, onAdded, onClose }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const nameBox = useRef(null);

  // Opening a dialog puts the cursor on its close button; move it to the name once it is open.
  useEffect(() => {
    const frame = requestAnimationFrame(() => nameBox.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  async function add(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const page = await api("/api/site/pages", { method: "POST", body: { title: title.trim() } });
      await onAdded(page.id);
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <Modal title="Add a page" description={`A site can have up to ${site.max_pages} pages.`} onClose={onClose} size="sm">
      <form onSubmit={add} className="space-y-4">
        <Input
          label="Page name"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={60}
          required
          ref={nameBox}
          placeholder="Gallery, Prices, Service area"
          error={fieldError(error, "title")}
        />
        {error && !fieldError(error, "title") && <ErrorMessage error={error} />}
        <FormActions>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || !title.trim()}>{busy ? "Adding…" : "Add page"}</Button>
        </FormActions>
      </form>
    </Modal>
  );
}
