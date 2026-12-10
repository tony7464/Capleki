import { useOnline } from "../utils/online";
import { copyFallback, unreachableWords } from "../utils/savedCopies";
import ErrorMessage from "./ErrorMessage";
import { Alert } from "./ui/Feedback";

// Why a card did not load. When the server could not be reached or is having trouble (and
// there is no saved copy on the phone) it says so in plain words instead of the browser's
// own, and the card asks again by itself; anything else shows as usual.
export default function LoadError({ error }) {
  const online = useOnline();
  if (!error) return null;
  if (copyFallback(error) === "copy") {
    return <Alert tone="info">{unreachableWords(online)} This was not saved on this phone. It loads when you have signal.</Alert>;
  }
  return <ErrorMessage error={error} />;
}
