import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { runLogout } from "../utils/authFlow";
import { leaveDesk } from "../utils/leaveGuard";

// Log out from a menu, and own up when it did not work.
// - logout: the session's logout (see AuthContext). It fails when the server cannot be
//   reached, and the person is then still signed in.
// Gives { busy, problem, run, dismiss }: busy while it runs, problem is the sentence to
// show when it failed ("" otherwise), run() starts it and answers whether it worked.
export function useLogout(logout) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function run() {
    if (busy) return false;
    // A quote or invoice with unsaved edits asks "Leave without saving?" first.
    return runLogout({ logout, mayLeave: () => leaveDesk.mayLeave(), setBusy, setProblem, navigate });
  }

  return { busy, problem, run, dismiss: () => setProblem("") };
}
