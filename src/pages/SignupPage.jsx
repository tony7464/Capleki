import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AuthScreen from "../components/AuthScreen";
import { Input } from "../components/Field";
import { Alert } from "../components/ui/Feedback";
import { TRIAL_DAYS, planById } from "../config/plans";
import { useAuth } from "../context/useAuth";
import { cx } from "../components/ui/styles";
import { PASSWORD_MISMATCH, confirmEmailLine, joinWithCodePath, passwordsMatch } from "../utils/authFlow";

// The plan picked on the pricing page, kept for when billing starts (a later update).
function rememberPlan(plan, yearly) {
  try {
    localStorage.setItem("cjt:plan", JSON.stringify({ plan: plan.id, yearly }));
  } catch {
    // Storage is off; the plan is picked again later.
  }
}

const ROLES = [
  { id: "owner", label: "Owner", hint: "I run the business" },
  { id: "manager", label: "Manager", hint: "I run jobs and the team" },
  { id: "employee", label: "Employee", hint: "I work on the crew" },
];

function RolePicker({ value, onChange }) {
  return (
    <fieldset>
      <legend className="mb-1.5 block text-sm font-medium text-fg">I am the</legend>
      <div className="grid grid-cols-3 gap-2">
        {ROLES.map((role) => (
          <label
            key={role.id}
            className={cx(
              "flex cursor-pointer flex-col rounded-lg border px-2.5 py-2 text-center transition-colors has-focus-visible:ring-4 has-focus-visible:ring-ring",
              value === role.id ? "border-primary bg-primary-soft ring-1 ring-primary" : "border-border hover:bg-surface-2",
            )}
          >
            <input
              type="radio"
              name="role"
              value={role.id}
              checked={value === role.id}
              onChange={() => onChange(role.id)}
              className="sr-only"
            />
            <span className="text-sm font-semibold text-fg">{role.label}</span>
            <span className="mt-0.5 text-xs leading-tight text-muted">{role.hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// Shown in place of the form (AuthScreen's done slot) once someone has asked to join.
function RequestSent({ result }) {
  return (
    <>
      <Alert tone="success" title={`Waiting for ${result.business_name || "the owner"}`}>
        We let them know you signed up. We will email you when they answer. You can log in with your email and
        password as soon as they approve you.
      </Alert>
      <p className="text-sm text-muted">{confirmEmailLine(result.verification, result.sent_to)}</p>
    </>
  );
}

// What signing up agrees to. The pages open in a new tab, so nothing typed is lost.
function TermsNote() {
  return (
    <>
      By signing up you agree to our{" "}
      <a href="/terms" target="_blank" rel="noreferrer" className="link tap-target">
        Terms
      </a>{" "}
      and{" "}
      <a href="/privacy" target="_blank" rel="noreferrer" className="link tap-target">
        Privacy Policy
      </a>
      .
    </>
  );
}

export default function SignupPage() {
  const { signup } = useAuth();
  const [params] = useSearchParams();
  const plan = planById(params.get("plan"));
  const yearly = params.get("billing") === "yearly";
  if (plan) rememberPlan(plan, yearly);
  // A join link from an owner (/signup?code=ABCD-EFGH) starts on Employee with the code filled in.
  const sharedCode = params.get("code") || "";
  const [role, setRole] = useState(() => {
    const asked = params.get("role");
    if (ROLES.some((option) => option.id === asked)) return asked;
    return sharedCode ? "employee" : "owner";
  });
  const [sent, setSent] = useState(null);
  // The company code of someone whose email already has an account: they log in and join
  // with it instead of signing up again.
  const [hasAccountCode, setHasAccountCode] = useState("");
  // This page is making the account right now, so the person goes to their new home.
  const [signingUp, setSigningUp] = useState(false);
  const owner = role === "owner";

  return (
    <AuthScreen
      title={sent ? "Request sent" : owner ? "Create your business account" : "Join your company"}
      subtitle={
        sent
          ? undefined
          : owner
            ? plan
              ? `Start your ${TRIAL_DAYS}-day free trial of the ${plan.name} plan. No card needed.`
              : `Start your ${TRIAL_DAYS}-day free trial. No card needed.`
            : "Ask your employer for the company code. They approve you before you can log in."
      }
      submitLabel={owner ? "Create account" : "Ask to join"}
      // Someone already logged in who opens a join link: on to Account, Join another
      // company, with the code filled in.
      signedInTo={sharedCode && !signingUp ? joinWithCodePath(sharedCode) : undefined}
      done={sent && <RequestSent result={sent} />}
      note={<TermsNote />}
      onSubmit={async (form) => {
        if (!passwordsMatch(form.get("password"), form.get("confirm"))) throw new Error(PASSWORD_MISMATCH);
        const body = {
          first_name: form.get("first_name"),
          last_name: form.get("last_name"),
          email: form.get("email"),
          password: form.get("password"),
          role,
        };
        if (owner) body.business_name = form.get("business_name");
        else body.join_code = form.get("join_code");
        setHasAccountCode("");
        setSigningUp(true);
        try {
          const result = await signup(body);
          if (result.pending) setSent({ ...result, sent_to: String(body.email || "").trim() });
        } catch (err) {
          setSigningUp(false);
          if (!owner && err.data?.code === "has_account") setHasAccountCode(String(body.join_code || "").trim());
          throw err;
        }
      }}
      footer={
        sent ? (
          <Link to="/login" className="link tap-target">
            Go to log in
          </Link>
        ) : (
          <>
            Already have an account?{" "}
            <Link to="/login" className="link tap-target">
              Log in
            </Link>
          </>
        )
      }
    >
      <RolePicker value={role} onChange={setRole} />
      <div className="grid grid-cols-2 gap-3">
        <Input label="First name" name="first_name" autoComplete="given-name" maxLength={60} required />
        <Input label="Last name" name="last_name" autoComplete="family-name" maxLength={60} required />
      </div>
      {owner ? (
        <Input
          key="business"
          label="Company name"
          name="business_name"
          autoComplete="organization"
          maxLength={100}
          required
          hint="Your customers see this on quotes, invoices, and texts."
        />
      ) : (
        <Input
          key="code"
          label="Company code"
          name="join_code"
          defaultValue={sharedCode}
          autoCapitalize="characters"
          autoComplete="off"
          placeholder="ABCD-EFGH"
          maxLength={32}
          required
          hint="The owner finds it on their Employees page."
        />
      )}
      <Input label="Email" name="email" type="email" autoComplete="email" autoCapitalize="none" required />
      <Input
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        hint="At least 8 characters."
      />
      <Input
        label="Confirm password"
        name="confirm"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
      />
      {hasAccountCode && (
        <Alert tone="info">
          Already use Capleki?{" "}
          <Link to="/login" state={{ from: joinWithCodePath(hasAccountCode) }} className="link tap-target font-medium">
            Log in and join with this code
          </Link>
        </Alert>
      )}
    </AuthScreen>
  );
}
