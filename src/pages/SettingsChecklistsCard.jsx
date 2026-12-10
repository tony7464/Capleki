import { useId, useState } from "react";
import { api } from "../api";
import CardLoad from "../components/CardLoad";
import ConfirmButton from "../components/ConfirmButton";
import ErrorMessage from "../components/ErrorMessage";
import { FormActions, Input, TextArea } from "../components/Field";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Alert } from "../components/ui/Feedback";
import { PlusIcon } from "../components/ui/Icons";
import { Modal } from "../components/ui/Modal";
import { useRetryAsync } from "../hooks";
import {
  ESTIMATE_VISIT,
  MAX_CHECKLIST_STEPS,
  MAX_STEP_LENGTH,
  checklistClash,
  checklistLines,
  checklistServiceOptions,
  checklistStepProblem,
} from "../utils/settings";

// Checklists per service type. Each job of that type gets a copy to tick off.
// offered: the services the business offers (the request form's list, or the defaults).
export default function SettingsChecklistsCard({ offered }) {
  const load = useRetryAsync(api, "/api/checklists");
  const { data, setData } = load;
  const [editing, setEditing] = useState(null);
  const services = checklistServiceOptions(offered);

  function saved(template, previous) {
    setData((current) => {
      // The edited checklist, and one it replaced, both make way for what the server sent back.
      const others = current.filter((item) => item.id !== previous?.id && item.id !== template?.id);
      return template ? [...others, template].sort((a, b) => a.service_type.localeCompare(b.service_type)) : others;
    });
  }

  return (
    <Card
      title="Job checklists"
      description="Steps for each service. Every job of that service gets its own copy for the crew to tick off."
      actions={
        <Button variant="secondary" size="sm" onClick={() => setEditing("new")}>
          <PlusIcon />
          New checklist
        </Button>
      }
    >
      {!data ? (
        <CardLoad load={load} />
      ) : data.length === 0 ? (
        <p className="rounded-lg bg-surface-2 px-3 py-4 text-center text-sm text-muted">No checklists yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {data.map((template) => (
            <li key={template.id}>
              <button
                type="button"
                onClick={() => setEditing(template)}
                className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-surface-2"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{template.service_type}</span>
                  <span className="block truncate text-xs text-muted">{template.items.join(" · ")}</span>
                </span>
                <span className="shrink-0 text-xs text-muted">{template.items.length} steps</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <TemplateEditor
          template={editing === "new" ? null : editing}
          templates={data || []}
          services={services}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}
    </Card>
  );
}

function TemplateEditor({ template, templates, services, onClose, onSaved }) {
  const listId = useId();
  const [service, setService] = useState(template?.service_type || "");
  const [steps, setSteps] = useState((template?.items || []).join("\n"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const lines = checklistLines(steps);
  const stepProblem = checklistStepProblem(lines);
  // Another checklist already has this service: saving replaces its steps, so it asks first.
  const clash = checklistClash(templates, service, template?.id ?? null);
  // The server found one this page did not know about (added on another device): ask too.
  const [serverClash, setServerClash] = useState(false);

  async function save(replace) {
    setSaving(true);
    setError(null);
    try {
      // The server moves an edited checklist to a new service in one step, and refuses to
      // replace another one unless asked (replace: true).
      const body = { service_type: service.trim(), items: lines, replace };
      if (template) body.id = template.id;
      const result = await api("/api/checklists", { method: "POST", body });
      onSaved(result, template);
      onClose();
    } catch (err) {
      setError(err);
      setServerClash(err.data?.code === "checklist_exists");
    } finally {
      setSaving(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    if (stepProblem || clash || serverClash) return;
    save(false);
  }

  return (
    <Modal title={template ? "Edit checklist" : "New checklist"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Input
          label="Service"
          value={service}
          onChange={(event) => {
            setService(event.target.value);
            setServerClash(false);
          }}
          list={listId}
          hint={`Jobs with this service get the checklist. Capital letters do not matter. For estimate visits, use the service "${ESTIMATE_VISIT}" and list what to look at and photograph.`}
          required
          maxLength={120}
        />
        <datalist id={listId}>
          {services.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <TextArea
          label="Steps"
          hint={`One step per line, up to ${MAX_CHECKLIST_STEPS}, each up to ${MAX_STEP_LENGTH} characters. ${lines.length} so far.`}
          error={stepProblem || undefined}
          rows="8"
          value={steps}
          onChange={(event) => setSteps(event.target.value)}
          required
        />
        <p className="text-xs text-muted">Jobs that already have their checklist keep it. Changes apply to jobs that open theirs from now on.</p>
        {clash && (
          <Alert tone="warning" title={`${clash.service_type} already has a checklist`}>
            Saving replaces its {clash.items.length} {clash.items.length === 1 ? "step" : "steps"} with these
            {template ? `, and the ${template.service_type} checklist goes` : ""}.
          </Alert>
        )}
        <ErrorMessage error={error} />
        <FormActions>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {clash || serverClash ? (
            <Button variant="danger" disabled={saving || !lines.length || Boolean(stepProblem)} onClick={() => save(true)}>
              {saving ? "Saving…" : `Replace the ${(clash?.service_type || service).trim()} checklist`}
            </Button>
          ) : (
            <Button type="submit" disabled={saving || !lines.length || Boolean(stepProblem)}>
              {saving ? "Saving…" : "Save checklist"}
            </Button>
          )}
        </FormActions>
      </form>
      {template && (
        <div className="mt-5 border-t border-border pt-4">
          <ConfirmButton
            label="Delete checklist"
            confirmLabel="Delete checklist"
            busyLabel="Deleting…"
            warning="New jobs of this service get no checklist. Jobs that already have one keep it."
            onConfirm={async () => {
              await api(`/api/checklists/${template.id}`, { method: "DELETE" });
              onSaved(null, template);
              onClose();
            }}
          />
        </div>
      )}
    </Modal>
  );
}
