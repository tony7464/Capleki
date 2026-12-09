import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { loginState } from "../utils/authFlow";
import { canVisit, homePath } from "../utils/roles";
import Loading from "./Loading";

// allow: "owner", "employee", "clients", or omitted for any logged-in user.
// The server enforces the same rules; this only keeps people off pages that would 403.
export default function ProtectedRoute({ allow, children }) {
  const { user, loading, signedOut } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  // The login page is told which page was wanted, so it can go there afterwards, and
  // whether the session just ended, so it can say so.
  if (!user) return <Navigate to="/login" replace state={loginState(location, signedOut)} />;
  if (!canVisit(user, allow)) return <Navigate to={homePath(user)} replace />;
  return children;
}
