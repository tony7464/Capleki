import { Link, useLocation } from "react-router-dom";
import AuthScreen from "../components/AuthScreen";
import { Input } from "../components/Field";
import { Alert } from "../components/ui/Feedback";
import { useAuth } from "../context/useAuth";
import { sessionEndedNotice } from "../utils/authFlow";

export default function LoginPage() {
  const { login } = useAuth();
  const { state } = useLocation();
  const ended = sessionEndedNotice(state);

  return (
    <AuthScreen
      title="Welcome back"
      subtitle="Log in to see your jobs and schedule. Owners and crew use the same page."
      submitLabel="Log in"
      onSubmit={(form) =>
        login({
          username: form.get("username"),
          password: form.get("password"),
        })
      }
      footer={
        <>
          New here?{" "}
          <Link to="/signup" className="link tap-target">
            Start a business
          </Link>{" "}
          or{" "}
          <Link to="/signup?role=employee" className="link tap-target">
            join your company
          </Link>
        </>
      }
    >
      {ended && <Alert tone="info">{ended}</Alert>}
      {/* Not type="email": an older account logs in with a username. The email keyboard
          (with @) is asked for instead, and the phone does not "correct" what is typed. */}
      <Input
        label="Email"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        inputMode="email"
        autoCorrect="off"
        spellCheck={false}
        required
        hint="Have an older account? Your username works too."
      />
      <Input label="Password" name="password" type="password" autoComplete="current-password" required />
      <p className="text-right text-sm">
        <Link to="/forgot-password" className="link tap-target">
          Forgot your password?
        </Link>
      </p>
    </AuthScreen>
  );
}
